"""Run against the local vinext development server on port 5193."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, sys
phase=sys.argv[1] if len(sys.argv)>1 else "depois"
out=Path(os.getenv("CAPTURES","../views"))
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1280,'height':1050})
    page.set_default_timeout(90000)
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.add_init_script("""window.draws=0;
    for(const key of ['drawElements','drawArrays']) {
      const proto=WebGL2RenderingContext.prototype, fn=proto[key];
      proto[key]=function(...args){window.draws++;return fn.apply(this,args)}
    }""")
    page.goto('http://localhost:5193/roadmap-lab',wait_until='domcontentloaded')
    canvas=page.locator('canvas[data-engine]')
    canvas.wait_for()
    section=page.locator('section').filter(has=canvas).last
    def button(name): return section.get_by_role('button',name=name,exact=True)
    def click(name): button(name).click()
    for key,label in [('normal','Montado'),('raio-x','Raio-X'),('explodida','Vista explodida')]:
        previous=page.evaluate('window.draws')
        click(label)
        expect(button(label)).to_have_attribute('aria-pressed','true')
        expect(button('Placa de vídeo')).to_have_attribute('aria-pressed','true')
        canvas.evaluate("c=>c.scrollIntoView({block:'center'})")
        page.wait_for_timeout(1500)
        draws=page.evaluate('window.draws')
        page.wait_for_timeout(1500)
        idle=page.evaluate('window.draws')-draws
        print(key, 'idle draw calls / 1.5 s:',idle,flush=True)
        if phase=='depois':
            assert idle==0
            if key!='normal': assert draws>previous, 'View did not redraw'
        section.screenshot(path=out/f'{phase}-{key}.png')
    if phase=='depois':
        slider=page.locator('#explosion-strength')
        slider.press('End')
        expect(slider).to_have_value('1.6')
        click('Memória RAM')
        for mode in ['Raio-X','Montado','Vista explodida']:
            click(mode)
            expect(button('Memória RAM')).to_have_attribute('aria-pressed','true')
        section.get_by_label('Isolar peça selecionada').check()
        click('Cooler')
        expect(button('Cooler')).to_have_attribute('aria-pressed','true')
        section.get_by_label('Isolar peça selecionada').uncheck()
        click('Montado')
        click('Lateral aberta')
        canvas.click(position={'x':486,'y':383})
        expect(button('Placa de vídeo')).to_have_attribute('aria-pressed','true')
        click('Iniciar montagem guiada')
        expect(button('Memória RAM')).to_be_disabled()
        click('Próxima')
        page.wait_for_timeout(900)
        frames=page.evaluate('window.draws')
        section.get_by_role('button',name='Reproduzir encaixe',exact=False).first.click()
        page.wait_for_timeout(1100)
        assert page.evaluate('window.draws') > frames, 'Guide did not render'
        section.get_by_role('button',name='Encerrar tutorial').click()
        expect(button('Memória RAM')).to_be_enabled()
        print('PASS selection, isolation, 160%, guide entry, advance, replay and exit')
    assert not errors,errors
    print('PASS',phase)
    browser.close()
