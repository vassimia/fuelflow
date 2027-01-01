"""Mudança de preço com turno aberto (corre depois de e2e_completo.py)."""
import re, os
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:5173'
SHOTS = '/home/claude/stack/shots_preco'
os.makedirs(SHOTS, exist_ok=True)
errors = []
def shot(page, name): page.screenshot(path=f'{SHOTS}/{name}.png', full_page=True)
def toast(page, text): expect(page.locator('.toast').filter(has_text=text).first).to_be_visible(timeout=10000)
def watch(page, tag):
    page.on('console', lambda m: m.type == 'error' and 'fonts.g' not in m.text and errors.append(f'{tag} {m.text}'))
    page.on('pageerror', lambda e: errors.append(f'{tag} PAGEERROR {e}'))
    page.on('dialog', lambda d: d.accept())
def login(page, user, pw, area=None):
    page.goto(BASE)
    if area: page.locator('.area-btn', has_text=area).first.click()
    else: page.get_by_role('button', name='Entrar na administração').click()
    page.get_by_label('Email ou nome de utilizador').fill(user); page.get_by_label('Senha').fill(pw)
    page.get_by_role('button', name='Entrar').click()

with sync_playwright() as p:
    b = p.chromium.launch()
    mc = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    op = mc.new_page(); watch(op, 'ABDUL')
    login(op, 'abdul', 'abdul123', 'Lado B')
    op.get_by_role('button', name='Abrir turno: Lado B').click()
    expect(op.get_by_role('button', name='Novo lançamento a crédito')).to_be_visible(timeout=10000)
    # Lado B: um tanque por produto, por isso sem troca de tanque nem aviso de troca; sem aba Outras
    expect(op.get_by_role('button', name=re.compile('Trocar tanque'))).to_have_count(0)
    expect(op.get_by_role('button', name='Trocar')).to_have_count(0)
    expect(op.get_by_role('tab', name='Outras')).to_have_count(0)

    ctx = b.new_context(viewport={'width': 1360, 'height': 900})
    ad = ctx.new_page(); watch(ad, 'ADM')
    login(ad, 'vassim@teste.co.mz', 'teste123')
    expect(ad.get_by_role('heading', name='Painel')).to_be_visible(timeout=15000)
    ad.goto(BASE + '/#/config/produtos')
    ad.locator('tbody tr', has_text='Gasolina').first.get_by_role('button', name='Editar').click()
    m = ad.locator('.modal')
    m.get_by_label('Preço de venda com IVA (MT)').fill('100')
    m.get_by_role('button', name=re.compile('Guardar')).click()
    expect(m.get_by_text('Há turnos abertos a vender Gasolina').first).to_be_visible(timeout=10000)
    expect(m.get_by_label(re.compile('Contador'))).to_have_count(2)
    m.get_by_label(re.compile('Contador B5 - S')).fill('60100')
    m.get_by_label(re.compile('Contador B6 - S')).fill('61100')
    shot(ad, 'M01_contadores')
    m.get_by_role('button', name=re.compile('Guardar')).click(); toast(ad, 'Preço mudado. 2 mangueiras')
    expect(ad.locator('tbody tr', has_text='Gasolina').first).to_contain_text('100,00')

    # operador fecha: gasolina +150 L em cada mangueira, gasóleo sem vendas
    op.reload(); op.get_by_role('tab', name='Fecho').click()
    expect(op.get_by_text('Preço mudou às').first).to_be_visible(timeout=10000)
    for code, e, man in [('B5 - D', '50000', '5000'), ('B6 - D', '51000', '5100'), ('B5 - S', '60150', '6150'), ('B6 - S', '61150', '6250')]:
        f = op.get_by_label(f'Electrónico final {code}'); f.fill(e); f.blur(); op.wait_for_timeout(150)
        mf = op.get_by_label(f'Manual final {code}'); mf.fill(man); mf.blur(); op.wait_for_timeout(150)
    expect(op.locator('.reading', has_text='B5 - S')).to_contain_text('14 814,00')   # 100×98,14 + 50×100
    shot(op, 'M02_fecho')
    op.get_by_label('Vareta TANQUE 5 - GASOLINA (L)').fill('11700'); op.get_by_label('Vareta TANQUE 6 - DIESEL (L)').fill('14000')
    op.get_by_label('Valor (MT)').fill('29628'); op.get_by_role('button', name='Adicionar valor').click(); toast(op, 'Valor registado')
    op.locator('.op-foot').get_by_role('button', name='Fechar turno').click()
    op.get_by_role('button', name='Confirmar e fechar').click()
    expect(op.get_by_text(re.compile(r'Turno #\d+ fechado'))).to_be_visible(timeout=15000)

    ad.goto(BASE + '/#/turnos'); ad.wait_for_timeout(1000)
    ad.locator('tbody tr', has_text='Lado B').first.click()
    expect(ad.get_by_text('→ 100,00').first).to_be_visible(timeout=10000)
    expect(ad.locator('.detail-aside')).to_contain_text('29 628,00')
    shot(ad, 'M03_detalhe')
    ad.goto(BASE + '/#/stock'); ad.wait_for_timeout(1000)
    ad.get_by_role('button', name='Medições').click()
    expect(ad.get_by_role('heading', name='Tendência por tanque')).to_be_visible()
    expect(ad.locator('.trend-card')).to_have_count(4)
    shot(ad, 'M04_tendencia')
    b.close()
print('ERRORS', errors)
