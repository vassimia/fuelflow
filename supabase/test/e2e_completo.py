"""Teste completo do FuelFlow, de uma base de dados vazia até ao fecho do dia.
Cobre: primeiro admin, produtos, preços de serviços, operadores/subgerente e áreas,
preparar lados, clientes pós/pré-pagos, turno de bombas (crédito, pré-pago, outras vendas,
troca de tanque, fecho), recepção de combustível, turno de lavagem, turno de óleos,
validação, resumo de consumo, pagamento, relatórios e todas as páginas do admin."""
import re, os, sys
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:5173'
SHOTS = '/home/claude/stack/shots_completo'
os.makedirs(SHOTS, exist_ok=True)
errors, passos = [], []
def passo(n): passos.append(n); print('✓', n, flush=True)
def shot(page, name): page.screenshot(path=f'{SHOTS}/{name}.png', full_page=True)
def toast(page, text): expect(page.locator('.toast').filter(has_text=text).first).to_be_visible(timeout=10000)
def watch(page, tag):
    page.on('console', lambda m: m.type == 'error' and 'fonts.g' not in m.text and errors.append(f'{tag} {m.text}'))
    page.on('pageerror', lambda e: errors.append(f'{tag} PAGEERROR {e}'))
    page.on('dialog', lambda d: d.accept())
def login(page, user, pw, area=None):
    page.goto(BASE)
    if area == 'recepcao': page.locator('.area-btn.wide').click()
    elif area: page.locator('.area-btn', has_text=area).first.click()
    else: page.get_by_role('button', name='Entrar na administração').click()
    page.get_by_label('Email ou nome de utilizador').fill(user)
    page.get_by_label('Senha').fill(pw)
    page.get_by_role('button', name='Entrar').click()
def mobile(b):
    return b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
def pick(sel, text):
    sel.select_option(sel.locator('option', has_text=text).first.get_attribute('value'))
def sair(page): page.locator('.op-head').get_by_role('button', name='Sair').click()

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1360, 'height': 900})
    ad = ctx.new_page(); watch(ad, 'ADM')

    # ---------- 1. Primeiro administrador
    ad.goto(BASE)
    expect(ad.get_by_role('heading', name='Criar conta de administrador')).to_be_visible(timeout=20000)
    ad.get_by_label('O teu nome').fill('Vassim')
    ad.get_by_label('Email').fill('vassim@teste.co.mz')
    ad.get_by_label(re.compile('^Senha')).first.fill('teste123')
    ad.get_by_label('Repetir senha').fill('teste123')
    ad.get_by_role('button', name='Criar conta e entrar').click()
    expect(ad.get_by_role('heading', name='Painel')).to_be_visible(timeout=20000)
    passo('primeiro admin criado e painel aberto')

    # ---------- 2. Produto óleo + preço de serviço
    ad.goto(BASE + '/#/config/produtos')
    ad.get_by_role('button', name='Novo produto').click()
    m = ad.locator('.modal')
    m.get_by_label('Nome').fill('Óleo 15W40 (1 L)')
    m.get_by_label('Tipo').select_option('lubrificante')
    m.get_by_label('Unidade').fill('un')
    m.get_by_label('Preço de venda com IVA (MT)').fill('550')
    m.get_by_role('button', name=re.compile('Guardar|Criar')).click(); toast(ad, '')
    expect(ad.locator('tbody tr', has_text='Óleo 15W40').first).to_be_visible()
    # preço de compra do gasóleo no cadastro do produto (só o admin)
    ad.locator('tbody tr', has_text='Gasóleo').first.get_by_role('button', name='Editar').click()
    m = ad.locator('.modal'); m.get_by_label('Preço de compra (MT)').fill('95')
    m.get_by_role('button', name=re.compile('Guardar')).click(); toast(ad, '')
    expect(ad.locator('tbody tr', has_text='Gasóleo').first).to_contain_text('95,00 MT')
    expect(ad.locator('tbody tr', has_text='Gasóleo').first).to_contain_text('25,70')
    ad.goto(BASE + '/#/config/areas')
    ad.locator('tr', has_text='Lavagem simples').get_by_role('button', name='Editar').click()
    m = ad.locator('.modal'); m.get_by_label('Preço (MT)').fill('250')
    m.get_by_role('button', name=re.compile('Guardar')).click(); toast(ad, '')
    expect(ad.locator('tr', has_text='Lavagem simples')).to_contain_text('250,00')
    passo('óleo na tabela, preço de compra do gasóleo e preço da lavagem simples')

    # ---------- 3. Utilizadores: Abdul (bombas), Carlos (subgerente: Lavagem + Óleos)
    ad.goto(BASE + '/#/config/utilizadores')
    for nome, user, pw, areas in [('Abdul', 'abdul', 'abdul123', ['Lado A', 'Lado B']), ('Carlos', 'carlos', 'carlos123', ['Lavagem', 'Óleos'])]:
        ad.get_by_role('button', name='Novo operador').click()
        m = ad.locator('.modal')
        m.get_by_label('Nome', exact=True).fill(nome); m.get_by_label('Nome de utilizador').fill(user); m.get_by_label('Senha').fill(pw)
        for a in areas: m.locator('label.check', has_text=re.compile(f'^{a}$')).click()
        m.get_by_role('button', name='Criar operador').click(); toast(ad, 'Operador criado')
        expect(ad.locator('tbody tr', has_text=nome)).to_be_visible()
    ad.get_by_label('Função de Carlos').select_option('subgerente'); toast(ad, 'Carlos: Subgerente')
    expect(ad.locator('tbody')).not_to_contain_text('+abdul')
    shot(ad, 'C01_utilizadores')
    passo('operador e subgerente criados com áreas')

    # ---------- 4. Preparar Lado A e Lado B
    ad.goto(BASE + '/#/stock')
    ad.get_by_role('button', name='Preparar Lado A').click()
    m = ad.locator('.modal')
    for nome, v in [('TANQUE 1 - DIESEL', '15200'), ('TANQUE 2 - DIESEL', '900'), ('TANQUE 3 - GASOLINA', '7000'), ('TANQUE 4 - GASOLINA', '18000')]:
        m.get_by_label(f'Nível {nome}').fill(v)
    m.locator('tr', has_text='TANQUE 1 - DIESEL').get_by_text('A trabalhar').click()
    m.locator('tr', has_text='TANQUE 3 - GASOLINA').get_by_text('A trabalhar').click()
    for code, e, man in [('B1 - D', '100000', '10000'), ('B1 - S', '200000', '20000'), ('B2 - D', '110000', '11000'), ('B2 - S', '210000', '21000'),
                         ('B3 - D', '120000', '12000'), ('B3 - S', '220000', '22000'), ('B4 - D', '130000', '13000'), ('B4 - S', '230000', '23000')]:
        m.get_by_label(f'Electrónico {code}', exact=True).fill(e); m.get_by_label(f'Manual {code}', exact=True).fill(man)
    m.get_by_role('button', name='Guardar e preparar Lado A').click(); toast(ad, 'Lado A preparado')
    ad.wait_for_timeout(600)
    ad.get_by_role('button', name='Preparar Lado B').click()
    m = ad.locator('.modal')
    m.get_by_label('Nível TANQUE 5 - GASOLINA').fill('12000'); m.get_by_label('Nível TANQUE 6 - DIESEL').fill('14000')
    for code, e, man in [('B5 - D', '50000', '5000'), ('B5 - S', '60000', '6000'), ('B6 - D', '51000', '5100'), ('B6 - S', '61000', '6100')]:
        m.get_by_label(f'Electrónico {code}', exact=True).fill(e); m.get_by_label(f'Manual {code}', exact=True).fill(man)
    m.get_by_role('button', name='Guardar e preparar Lado B').click(); toast(ad, 'Lado B preparado')
    ad.wait_for_timeout(600); shot(ad, 'C02_stock')
    passo('Lado A e Lado B preparados (níveis, tanques a trabalhar, contadores)')

    # ---------- 5. Clientes: pós-pago com limite e pré-pago com carregamento
    ad.goto(BASE + '/#/clientes')
    for nome, tipo in [('EDM - DTCN', 'pos'), ('ONG Esperança', 'pre')]:
        ad.get_by_role('button', name='Novo cliente').click()
        m = ad.locator('.modal'); m.get_by_label('Nome da empresa / cliente').fill(nome)
        if tipo == 'pre': m.locator('label.prod-btn', has_text='Pré-pago').click()
        else: m.get_by_label('Limite de crédito (MT)').fill('50000')
        m.get_by_role('button', name='Criar cliente').click(); toast(ad, 'Cliente criado')
    ad.locator('tbody tr', has_text='ONG Esperança').click()
    ad.get_by_role('button', name='Registar carregamento').click()
    m = ad.locator('.modal'); m.get_by_label('Valor (MT)').fill('5000')
    m.get_by_role('button', name='Registar carregamento').click(); toast(ad, 'Carregamento registado')
    passo('clientes pós-pago e pré-pago, carregamento de 5 000 MT')

    # ---------- 6. Turno de bombas no Lado A (Abdul, telemóvel)
    mc = mobile(b); op = mc.new_page(); watch(op, 'ABDUL')
    login(op, 'abdul', 'abdul123', 'Lado A')
    expect(op.get_by_role('button', name='Abrir turno: Lado A')).to_be_enabled(timeout=15000)
    op.get_by_role('button', name='Abrir turno: Lado A').click()
    expect(op.get_by_role('button', name='Novo lançamento a crédito')).to_be_visible(timeout=10000)
    # crédito pós-pago
    op.get_by_role('button', name='Novo lançamento a crédito').click()
    m = op.locator('.modal'); m.get_by_label('Cliente').select_option(label='EDM - DTCN')
    pick(m.get_by_label('Produto'), 'Gasóleo')
    m.get_by_label(re.compile('Quantidade')).fill('40'); m.get_by_label('Nº requisição').fill('REQ-001'); m.get_by_label('Matrícula').fill('AAA-111-MC')
    m.get_by_role('button', name='Registar lançamento').click(); toast(op, 'Lançamento registado')
    # pré-pago acima do saldo: bloqueado; dentro do saldo: aceite
    op.get_by_role('button', name='Novo lançamento a crédito').click()
    m = op.locator('.modal'); m.get_by_label('Cliente').select_option(label='ONG Esperança (pré-pago)')
    pick(m.get_by_label('Produto'), 'Gasóleo')
    m.get_by_label(re.compile('Quantidade')).fill('50')
    expect(m.get_by_role('button', name='Saldo insuficiente')).to_be_disabled()
    m.get_by_label(re.compile('Quantidade')).fill('20')
    m.get_by_role('button', name='Registar lançamento').click(); toast(op, 'Lançamento registado')
    # lado das bombas: sem aba Outras (os óleos vendem-se na área Óleos)
    expect(op.get_by_role('tab', name='Outras')).to_have_count(0)
    # troca de tanque de gasóleo (T1 → T2): o Lado A tem 2 tanques por produto
    op.get_by_role('button', name=re.compile('Trocar tanque')).click()
    m = op.locator('.modal')
    m.get_by_role('radio', name='Gasóleo').click()
    m.get_by_label(re.compile('Sobra no')).fill('300')
    for code, v, man in [('B1 - D', '100300', '10300'), ('B2 - D', '110200', '11200'), ('B3 - D', '120100', '12100'), ('B4 - D', '130100', '13100')]:
        m.get_by_label(f'Contador {code}').fill(v); m.get_by_label(f'Manual {code}').fill(man)
    m.get_by_role('button', name='Registar troca').click(); toast(op, 'Troca registada')
    shot(op, 'C03_turno_bombas')
    # fecho
    op.get_by_role('tab', name='Fecho').click()
    # electrónico conta; manual confere (B2 - S com +3 L no manual)
    for code, e, man in [('B1 - D', '100500', '10500'), ('B2 - D', '110400', '11400'), ('B3 - D', '120300', '12300'), ('B4 - D', '130200', '13200'),
                         ('B1 - S', '200300', '20300'), ('B2 - S', '210200', '21203'), ('B3 - S', '220100', '22100'), ('B4 - S', '230100', '23100')]:
        f = op.get_by_label(f'Electrónico final {code}'); f.fill(e); f.blur(); op.wait_for_timeout(120)
        if code == 'B4 - S': expect(op.locator('.op-foot').get_by_role('button', name=re.compile('Falta a leitura manual'))).to_be_disabled()
        mf = op.get_by_label(f'Manual final {code}'); mf.fill(man); mf.blur(); op.wait_for_timeout(120)
    expect(op.locator('.reading', has_text='B2 - S').get_by_text('+3,00 L que o electrónico')).to_be_visible()
    # vareta (medição cega): o caixa não vê o nível do sistema
    expect(op.get_by_role('heading', name='2. Vareta dos tanques')).to_be_visible()
    expect(op.locator('.op-foot').get_by_role('button', name=re.compile('Falta a vareta de 2 tanques'))).to_be_disabled()
    expect(op.get_by_text('6 300')).to_have_count(0)
    op.get_by_label('Vareta TANQUE 2 - DIESEL (L)').fill('180')
    op.get_by_label('Vareta TANQUE 3 - GASOLINA (L)').fill('6230')
    op.get_by_label('Valor (MT)').fill('150000'); op.get_by_role('button', name='Adicionar valor').click(); toast(op, 'Valor registado')
    op.wait_for_timeout(500); shot(op, 'C04_fecho_bombas')
    op.locator('.op-foot').get_by_role('button', name='Fechar turno').click()
    op.get_by_role('button', name='Confirmar e fechar').click()
    expect(op.get_by_text(re.compile(r'Turno #\d+ fechado'))).to_be_visible(timeout=15000)
    shot(op, 'C05_fechado_bombas')
    mc.close()
    passo('turno Lado A: crédito, pré-pago (bloqueio e aceite), troca de tanque, fecho; sem aba Outras')

    # ---------- 7. Subgerente: recepção e turno de lavagem; depois óleos
    mc = mobile(b); sg = mc.new_page(); watch(sg, 'CARLOS')
    login(sg, 'carlos', 'carlos123', 'recepcao')
    expect(sg.get_by_role('heading', name='Recepção de combustível')).to_be_visible(timeout=15000)
    sg.locator('.tank-pick', has_text='TANQUE 1 - DIESEL').click()
    sg.get_by_label('Nº da factura Petromoc').fill('PM-1001'); sg.get_by_label('Litros na factura').fill('10000')
    sg.get_by_label('Antes (L)').fill('300'); sg.get_by_label('Depois (L)').fill('10280')
    expect(sg.get_by_text('Faltam')).to_be_visible()
    sg.locator('.op-foot').get_by_role('button', name=re.compile('Registar')).click(); toast(sg, 'Recepção registada')
    sg.locator('.op-head').get_by_role('button', name='Recepção').click()
    sg.locator('label', has_text='Lavagem').first.click()
    sg.get_by_role('button', name='Abrir turno: Lavagem').click()
    sg.get_by_role('button', name='Novo serviço').click()
    m = sg.locator('.modal'); m.locator('.prod-btn', has_text='Lavagem simples').click()
    m.get_by_label('Matrícula').fill('ABC-123-MP'); m.get_by_label('Feito por').fill('Zé')
    m.get_by_role('button', name='Registar serviço').click(); toast(sg, 'Serviço registado')
    sg.get_by_role('tab', name='Fecho').click()
    sg.get_by_label('Valor (MT)').fill('250'); sg.get_by_role('button', name='Adicionar valor').click(); toast(sg, 'Valor registado')
    sg.locator('.op-foot').get_by_role('button', name='Fechar turno').click()
    sg.get_by_role('button', name='Confirmar e fechar').click()
    expect(sg.get_by_text(re.compile(r'Turno #\d+ fechado'))).to_be_visible(timeout=15000)
    mc.close()
    passo('subgerente: recepção com vareta, turno de lavagem aberto e fechado')

    mc = mobile(b); ol = mc.new_page(); watch(ol, 'OLEOS')
    login(ol, 'carlos', 'carlos123', 'Óleos')
    ol.get_by_role('button', name='Abrir turno: Óleos').click()
    ol.get_by_label('Quantidade').fill('3'); ol.get_by_role('button', name='Registar venda').click(); toast(ol, 'Venda registada')
    ol.get_by_role('tab', name='Fecho').click()
    ol.get_by_label('Valor (MT)').fill('1650'); ol.get_by_role('button', name='Adicionar valor').click(); toast(ol, 'Valor registado')
    ol.locator('.op-foot').get_by_role('button', name='Fechar turno').click()
    ol.get_by_role('button', name='Confirmar e fechar').click()
    expect(ol.get_by_text(re.compile(r'Turno #\d+ fechado'))).to_be_visible(timeout=15000)
    mc.close()
    passo('turno de óleos aberto e fechado')

    # ---------- 8. Admin: validar, tanques, resumo, pagamento, relatórios
    ad.goto(BASE + '/#/turnos'); ad.wait_for_timeout(1200)
    expect(ad.locator('tbody tr')).to_have_count(3)
    ad.locator('tbody tr', has_text='Lado A').first.click()
    expect(ad.get_by_role('heading', name='Fecho de caixa')).to_be_visible(timeout=10000)
    vp = ad.locator('.panel', has_text='Vareta no fecho')
    expect(vp.locator('tr', has_text='TANQUE 2')).to_contain_text('−20,00 L')
    expect(vp.locator('tr', has_text='TANQUE 3')).to_contain_text('−70,00 L')
    expect(vp.locator('tr', has_text='TANQUE 3').locator('.neg')).to_have_count(1)
    expect(ad.locator('tr', has_text='B2 - S').first).to_contain_text('(+3,00)')
    shot(ad, 'C06_turno_detalhe')
    ad.get_by_role('button', name='Validar').click(); toast(ad, '')
    passo('turno validado pelo admin; vareta do fecho com diferenças (−20 L normal, −70 L alerta)')
    ad.goto(BASE + '/#/'); ad.wait_for_timeout(1200)
    expect(ad.get_by_text('Vareta fora da tolerância (50 L):')).to_be_visible()
    expect(ad.get_by_text('Manual e electrónico não batem (2 L):')).to_be_visible()
    passo('avisos da vareta e do manual/electrónico no painel')

    ad.goto(BASE + '/#/stock'); ad.wait_for_timeout(1000)
    ad.get_by_role('button', name=re.compile('Recepções e compras')).click()
    expect(ad.locator('tbody tr', has_text='PM-1001')).to_contain_text('−20,00 L')
    # a recepção do subgerente ficou sozinha com o preço de compra do produto
    ad.get_by_role('button', name=re.compile('Recepções e compras')).click()
    expect(ad.locator('tbody tr', has_text='PM-1001')).to_contain_text('95,00')
    expect(ad.locator('tbody tr', has_text='PM-1001')).to_contain_text('950 000,00 MT')
    expect(ad.get_by_role('button', name='Pôr preço')).to_have_count(0)
    passo('recepção do subgerente com o preço de compra do produto (automático)')
    ad.get_by_role('button', name='Ciclos e perdas').click(); ad.wait_for_timeout(500)
    shot(ad, 'C07_ciclos')
    passo('recepção e ciclos visíveis no stock')

    ad.goto(BASE + '/#/clientes'); ad.locator('tbody tr', has_text='EDM - DTCN').click()
    expect(ad.locator('.figures')).to_contain_text('4 828,00 MT')
    ad.get_by_role('button', name='Emitir resumo').click()
    import datetime; hoje = datetime.date.today().isoformat(); ini = hoje[:8] + '01'
    m = ad.locator('.modal'); m.get_by_label('Período: de').fill(ini); m.get_by_label('até').fill(hoje)
    expect(m).to_contain_text('4 828,00')
    m.get_by_role('button', name='Emitir resumo').click(); toast(ad, 'Resumo de consumo emitido')
    ad.get_by_role('button', name='Registar pagamento').click()
    m = ad.locator('.modal'); m.get_by_label('Valor (MT)').fill('4828')
    m.get_by_role('button', name='Registar pagamento').click(); toast(ad, 'Pagamento registado')
    expect(ad.locator('.figures')).to_contain_text('0,00 MT')
    passo('resumo de consumo emitido e dívida paga')

    ad.goto(BASE + '/#/clientes'); ad.locator('tbody tr', has_text='ONG Esperança').click()
    expect(ad.locator('.figures')).to_contain_text('2 586,00 MT')   # 5000 - 20 × 120,70
    passo('saldo pré-pago correcto depois do abastecimento')

    ad.goto(BASE + '/#/relatorios'); ad.wait_for_timeout(1500)
    mg = ad.locator('.panel', has_text='Compras e margem do combustível')
    row = mg.locator('tbody tr', has_text='Gasóleo')
    expect(row).to_contain_text('1 400,00 L'); expect(row).to_contain_text('168 980,00 MT')
    expect(row).to_contain_text('133 000,00 MT'); expect(row).to_contain_text('35 980,00 MT'); expect(row).to_contain_text('25,70')
    shot(ad, 'C09_margem')
    passo('margem do gasóleo: 1 400 L × (120,70 − 95,00) = 35 980 MT')
    for r in ['', 'turnos', 'stock', 'clientes', 'lancamentos', 'pagamentos', 'faturas', 'relatorios', 'config', 'config/produtos', 'config/mangueiras', 'config/areas', 'config/utilizadores', 'config/conta']:
        ad.goto(f'{BASE}/#/{r}'); ad.wait_for_timeout(900)
        expect(ad.locator('.page h1').first).to_be_visible()
    shot(ad, 'C08_painel')
    passo('todas as páginas do admin abrem')
    b.close()

print('PASSOS', len(passos))
print('ERRORS', errors)
