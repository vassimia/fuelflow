import os
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:5173'
OUT = '/home/claude/stack/copia'
os.makedirs(OUT, exist_ok=True)
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}, accept_downloads=True)
    ad = ctx.new_page()
    ad.on('console', lambda m: m.type == 'error' and 'fonts.g' not in m.text and errors.append(m.text))
    ad.on('pageerror', lambda e: errors.append(str(e)))
    ad.goto(BASE); ad.get_by_role('button', name='Entrar na administração').click()
    ad.get_by_label('Email ou nome de utilizador').fill('vassim@teste.co.mz'); ad.get_by_label('Senha').fill('teste123')
    ad.get_by_role('button', name='Entrar').click()
    expect(ad.get_by_text('Ainda não fizeste uma cópia de segurança.')).to_be_visible(timeout=15000)
    ad.screenshot(path=f'{OUT}/painel_aviso.png')
    ad.get_by_role('button', name='Fazer cópia').click()
    expect(ad.get_by_role('heading', name='Descarregar todos os dados')).to_be_visible()
    with ad.expect_download(timeout=60000) as dl:
        ad.get_by_role('button', name='Descarregar cópia completa (Excel)').click()
    d = dl.value
    path = f'{OUT}/{d.suggested_filename}'; d.save_as(path)
    expect(ad.locator('.toast').filter(has_text='Cópia de segurança descarregada').first).to_be_visible(timeout=10000)
    expect(ad.get_by_text('Última cópia feita neste computador')).to_be_visible()
    ad.screenshot(path=f'{OUT}/copia_feita.png')
    ad.goto(BASE + '/#/'); ad.wait_for_timeout(1200)
    expect(ad.get_by_text('Ainda não fizeste uma cópia de segurança.')).to_have_count(0)
    print('FICHEIRO', path)
    b.close()
print('ERRORS', errors)
