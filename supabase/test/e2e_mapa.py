"""Mapa mensal para as Finanças (corre depois de e2e_completo.py, com a mesma base)."""
import re, os, datetime
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:5173'
OUT = '/home/claude/stack/mapa'
os.makedirs(OUT, exist_ok=True)
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1360, 'height': 900})
    ctx.add_init_script("window.print = () => { const el = document.querySelector('.print-only'); window.__doc = el ? el.innerHTML : null }")
    ad = ctx.new_page()
    ad.on('console', lambda m: m.type == 'error' and 'fonts.g' not in m.text and errors.append(m.text))
    ad.on('pageerror', lambda e: errors.append(str(e)))
    ad.goto(BASE); ad.get_by_role('button', name='Entrar na administração').click()
    ad.get_by_label('Email ou nome de utilizador').fill('vassim@teste.co.mz'); ad.get_by_label('Senha').fill('teste123')
    ad.get_by_role('button', name='Entrar').click()
    expect(ad.get_by_role('heading', name='Painel')).to_be_visible(timeout=15000)
    ad.goto(BASE + '/#/relatorios')
    mp = ad.locator('.panel', has_text='Mapa mensal para as Finanças')
    expect(mp).to_be_visible(timeout=15000)
    hoje = datetime.date.today()
    linha = mp.locator('tbody tr', has_text=hoje.strftime('%d/%m/%Y'))
    expect(linha).to_contain_text('1 400,00')       # diesel litros
    expect(linha).to_contain_text('168 980,00')     # diesel valor
    expect(linha).to_contain_text('68 698,00')      # gasolina valor
    expect(linha).to_contain_text('250,00')         # lavagem
    expect(linha).to_contain_text('1 650,00')       # óleos
    tot = mp.locator('tfoot tr')
    expect(tot).to_contain_text('239 578,00 MT')    # 168 980 + 68 698 + 250 + 1 650
    dias = mp.locator('tbody tr').count()
    ad.screenshot(path=f'{OUT}/mapa_ecra.png', full_page=True)
    mp.get_by_role('button', name='Imprimir mapa').click()
    ad.wait_for_function('window.__doc')
    doc = ad.evaluate('window.__doc')
    css = ad.evaluate("[...document.querySelectorAll('link[rel=stylesheet],style')].map(e => e.outerHTML).join('')")
    pg = ctx.new_page()
    pg.goto(BASE + '/#/nada')
    pg.evaluate("([css, doc]) => { document.head.insertAdjacentHTML('beforeend', css); document.body.className = 'printing'; document.body.innerHTML = '<div class=\"print-only\">' + doc + '</div>' }", [css, doc])
    pg.emulate_media(media='print')
    pg.pdf(path=f'{OUT}/mapa.pdf', format='A4', landscape=True, print_background=True, prefer_css_page_size=True)
    pg.set_viewport_size({'width': 1123, 'height': 794})
    pg.screenshot(path=f'{OUT}/mapa_impresso.png', full_page=True)
    print('DIAS', dias)
    b.close()
print('ERRORS', errors)
