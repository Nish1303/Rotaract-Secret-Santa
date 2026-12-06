"""
End-to-end browser test (needs: pip install playwright + a Chromium/Chrome).
Start the dev server first:  node dev/dev-server.js
Then:                        python3 dev/test-ui.py
"""
import re, sys
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8080"
SHOTS = sys.argv[1] if len(sys.argv) > 1 else "/tmp/shots"
import os; os.makedirs(SHOTS, exist_ok=True)

names = ["Nimal Perera", "Kavindi Silva", "Sahan Fernando", "Dilini Jayasuriya"]
gifts = ["Scented candle", "Notebook set", "Mug", "Hand cream", "Keychain"]

def fill_wishlist(page, tag):
    rows = page.locator("#giftRows .gift-row")
    for i, n in enumerate(gifts):
        rows.nth(i).locator("[data-k=name]").fill(f"{tag} {n}")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    errors = []

    # ---------- admin: login, add names, settings ----------
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(f"{BASE}/admin.html")
    page.fill("#pw", "wrong"); page.click("#loginBtn")
    page.wait_for_selector("#loginError:not([hidden])")
    assert "Incorrect" in page.inner_text("#loginError")
    page.fill("#pw", "dev-password"); page.click("#loginBtn")
    page.wait_for_selector("#dash:not([hidden])")
    page.click("[data-tab=add]")
    page.fill("#namesText", "\n".join(names))
    page.click("#addBtn")
    page.wait_for_selector("#rows tr")
    assert page.locator("#rows tr").count() == 4
    page.click("[data-tab=settings]")
    page.fill("#setMax", "1000")
    page.fill("#setPopTitle", "Merry Christmas! 🎄")
    page.fill("#setPopMsg", "Gift exchange is on 20th December at the board meeting.\nKeep it a secret!")
    page.click("#saveSettingsBtn")
    page.wait_for_selector("#flash:not([hidden])")
    page.screenshot(path=f"{SHOTS}/admin-settings.png")
    page.click("[data-tab=people]")

    # ---------- participants ----------
    def participant(idx, shot=False):
        c = browser.new_context(viewport={"width": 420, "height": 860})
        p = c.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        p.goto(BASE)
        p.wait_for_selector("#view-login:not([hidden])")
        p.select_option("#nameSelect", label=names[idx])
        p.fill("#email", f"user{idx}@example.com")
        p.fill("#phone", "0771234567")
        if shot: p.screenshot(path=f"{SHOTS}/p-login.png", full_page=True)
        p.click("#loginBtn")
        p.wait_for_selector("#view-wishlist:not([hidden])")
        assert p.locator("#giftRows [data-k=price]").count() == 0, "price inputs should be gone"
        fill_wishlist(p, names[idx].split()[0])
        if shot: p.screenshot(path=f"{SHOTS}/p-wishlist.png", full_page=True)
        if idx == 1:   # only 3 of the 5 gift boxes are filled
            for r in (3, 4):
                p.locator("#giftRows .gift-row").nth(r).locator("[data-k=name]").fill("")
        if idx == 3:   # wish list is optional: skip it
            p.click("#skipBtn")
            p.wait_for_selector("#view-draw:not([hidden])")
            assert not p.locator("#myListNone").is_hidden(), "skip message missing"
            return c, p
        p.click("#wishBtn")
        p.wait_for_selector("#view-draw:not([hidden])")
        if shot: p.screenshot(path=f"{SHOTS}/p-draw.png", full_page=True)
        return c, p

    results = {}
    pages = []
    for i in range(4):
        c, p = participant(i, shot=(i == 0))
        p.click("#drawBtn")
        p.wait_for_selector("#view-result:not([hidden])", timeout=15000)
        who = p.inner_text("#resultName")
        assert who != names[i], "drew self"
        if who == names[3]:
            assert "wish list" in p.inner_text("#resultPending"), "no note about missing wish list"
        if who == names[1]:
            lst = p.inner_text("#resultList")
            assert "Notebook set" in lst and "Hand cream" not in lst and "Rs." not in lst and lst.count("Kavindi") == 3, lst
        results[names[i]] = who
        p.wait_for_selector("#msgDialog[open]", timeout=8000)
        assert "Merry Christmas" in p.inner_text("#msgTitle")
        assert "Keep it a secret" in p.inner_text("#msgBody")
        if i == 0:
            p.screenshot(path=f"{SHOTS}/p-popup.png")
        p.click("#msgClose")
        assert not p.locator("#msgDialog").evaluate("d => d.open")
        if i == 0:
            p.screenshot(path=f"{SHOTS}/p-result.png", full_page=True)
        # refresh keeps the session and shows the same result
        p.reload()
        p.wait_for_selector("#view-result:not([hidden])")
        assert p.inner_text("#resultName") == who
        pages.append((c, p))

    assert len(set(results.values())) == 4, results
    print("draw results:", results)

    # ---------- admin sees everything ----------
    page.click("#refreshBtn")
    page.wait_for_function("document.querySelectorAll('#rows tr').length >= 4")
    text = page.inner_text("#rows")
    for giver, target in results.items():
        assert giver in text and target in text
    page.locator("#rows tr").first.locator("text=View").click()
    page.wait_for_selector("tr.detail")
    page.screenshot(path=f"{SHOTS}/admin-people.png", full_page=True)

    # CSV export works
    with page.expect_download() as dl:
        page.click("#csvBtn")
    csv = open(dl.value.path(), encoding="utf-8-sig").read()
    assert "Gives a gift to" in csv and names[0] in csv

    # wrong person cannot log in as someone else
    c2 = browser.new_context(); p2 = c2.new_page(); p2.goto(BASE)
    p2.wait_for_selector("#view-login:not([hidden])")
    p2.select_option("#nameSelect", label=names[0]); p2.fill("#email", "imposter@example.com"); p2.click("#loginBtn")
    p2.wait_for_selector("#loginError:not([hidden])")
    assert "does not match" in p2.inner_text("#loginError")

    # mobile admin screenshot
    c3 = browser.new_context(viewport={"width": 420, "height": 860}); p3 = c3.new_page(); p3.goto(f"{BASE}/admin.html")
    p3.screenshot(path=f"{SHOTS}/admin-mobile-login.png")

    print("JS console/page errors:", errors or "none")
    assert not [e for e in errors if "fonts.g" not in e and "net::ERR" not in e and "logo.png" not in e and "404" not in e], errors
    browser.close()
print("UI test passed")
