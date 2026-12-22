"""Run with Python Playwright and Chromium on a fresh local pnpm dev with D1 migrations applied."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:5173"
LAB = "/meu-pc?view=visual-lab"
OUT = Path(os.environ.get("CAPTURES", "../profile-evidence"))
OUT.mkdir(exist_ok=True, parents=True)


def part(key, category, name, **specs):
    return dict(id=key, category=category, brand="Teste", name=name, price=0,
                summary="Peça fictícia", tags=[], quality="boa", qualityNote="", specs=specs)


def seed(api):
    assert api.get("/api/profile").status == 401
    response = api.get("/signin-with-chatgpt?return_to=/api/profile")
    assert response.ok and response.url == BASE + "/api/profile"
    saved = response.json()
    profile = saved["profile"]
    if saved["revision"]:
        assert profile["displayName"] == "Perfil QA C3", "Use an isolated empty D1 database"
        return saved
    profile.update(displayName="Perfil QA C3", customParts=[
        part("qa-gpu", "gpu", "Aurora QA 12 GB", length=321, tgp=160, vram=12),
        part("qa-case", "case", "Gabinete QA Mini", gpuLength=285),
        part("qa-wide", "case", "Gabinete QA Max", gpuLength=355),
    ])
    for key, name, gpu, case in [
        ("currentBuild", "Orion QA", "qa-gpu", "qa-case"),
        ("draftBuild", "Vega QA", "rx7600", "qa-wide"),
    ]:
        profile[key].update(name=name, parts=dict(cpu=["r5-3600"], gpu=[gpu], case=[case],
            motherboard=["asus-prime-b550ma"], psu=["mach1-steady-750"], memory=["xpg-16-ddr4-3200"]))
    result = api.put("/api/profile", data=dict(profile=profile, expectedRevision=None))
    assert result.ok, result.status
    saved = api.get("/api/profile").json()
    assert saved["revision"] and saved["profile"] == profile
    return saved


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
                                 args=["--enable-unsafe-swiftshader"])
    ctx = browser.new_context(base_url=BASE, viewport={"width": 1480, "height": 1000})
    before = seed(ctx.request)
    print("Chromium", browser.version, "revision", before["revision"])
    errors, writes = [], []

    def observe(page):
        page.set_default_timeout(45000)
        page.on("pageerror", lambda error: (print(error), errors.append(str(error))))
        page.on("request", lambda r: writes.append((r.method, r.url))
                if r.url.startswith(BASE + "/api/") and r.method != "GET" else None)
        return page

    def unchanged(label):
        assert ctx.request.get("/api/profile").json() == before, label
        assert not writes, writes
        print(label, "OK, profile + revision + savedAt + history unchanged")

    def capture(page, name):
        page.wait_for_timeout(800)
        page.screenshot(path=OUT / (name + ".png"))

    page = observe(ctx.new_page())
    page.goto(LAB, wait_until="domcontentloaded")
    source = page.locator("#visual-lab-source")
    gpu = page.locator("#gpu")
    expect.set_options(timeout=45000)

    def check(key, name, selected):
        expect(source).to_have_value(key)
        expect(page.get_by_role("heading", name="Laboratório 3D · " + name)).to_be_visible()
        expect(gpu).to_have_value(selected)
        unchanged(name)

    def simulate(value, detail):
        gpu.select_option(value)
        expect(gpu).to_have_value(value)
        expect(page.get_by_text(detail, exact=False).first).to_be_visible()
        unchanged(value or "no GPU")

    check("current", "Orion QA", "qa-gpu")
    expect(page.get_by_text("321 mm de placa para 285 mm informados no gabinete.", exact=True)).to_be_visible()
    expect(page.locator("canvas").first).to_be_visible()
    capture(page, "01-atual")
    simulate("rtx3050-gainward", "245 mm de placa para 285 mm")
    capture(page, "02-simulacao")
    simulate("", "Nenhuma placa de vídeo selecionada.")
    capture(page, "02b-sem-gpu")
    source.select_option("draft")
    check("draft", "Vega QA", "rx7600")
    capture(page, "03-montador")
    simulate("qa-gpu", "321 mm de placa para 355 mm")
    capture(page, "04-personalizada")
    expect(page.locator("h3").filter(has_text="Aurora QA")).to_be_visible()
    page.locator("canvas").first.evaluate("el => el.scrollIntoView({block:'center'})")
    page.wait_for_timeout(2200)
    capture(page, "05-3d")
    source.select_option("current")
    check("current", "Orion QA", "qa-gpu")
    source.select_option("draft")
    check("draft", "Vega QA", "rx7600")
    page.reload(wait_until="domcontentloaded")
    check("current", "Orion QA", "qa-gpu")
    capture(page, "06-recarregado")
    page.close()

    demo = observe(browser.new_page(base_url=BASE, viewport={"width": 1480, "height": 1000}))
    reads = []
    demo.on("request", lambda r: reads.append(r.url) if "/api/profile" in r.url else None)
    static = browser.new_page(base_url=BASE, java_script_enabled=False)
    static.goto("/roadmap-lab", wait_until="domcontentloaded")
    expect(static.locator("#gpu")).to_be_disabled()
    static.close()
    print("Demo selector disabled before hydration")
    demo.goto("/roadmap-lab", wait_until="domcontentloaded")
    expect(demo.locator("#gpu")).to_have_value("rtx3050-gainward")
    expect(demo.locator("#visual-lab-source, option[value=qa-gpu]")).to_have_count(0)
    expect(demo.locator("canvas").first).to_be_visible()
    expect(demo.locator("#gpu")).to_be_enabled()
    demo.locator("#gpu").select_option("rx7600")
    expect(demo.locator("h3").filter(has_text="Radeon RX 7600")).to_be_visible()
    capture(demo, "07-demo")
    unchanged("demo rx7600")
    demo.reload(wait_until="domcontentloaded")
    expect(demo.locator("#gpu")).to_have_value("rtx3050-gainward")
    assert not reads, reads
    unchanged("anonymous demo")
    assert not errors, errors
    print("PASS: no API writes after seed, no page errors")
    browser.close()
