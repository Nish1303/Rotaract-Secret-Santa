# Rotaract Secret Santa 🎅

A simple Secret Santa website for the Rotaract Club of University of Kelaniya board (works for any group size).

**How it works**

1. **You (admin)** add the name list, the gift budget and the pop-up message.
2. **Each person** picks their name, enters their email (and contact number), optionally lists **up to 5 gift ideas** (names only, no prices, they can fill 0 to 5 or skip), then taps **Draw my name**.
3. They see **only their own match** and that person's wish list, a pop-up with your message appears, and an **email** with the same details is sent to them.
4. **Only you** can see who drew whom, in the admin panel (`/admin.html`).

Nobody can draw themselves, and nobody can be drawn twice. The draw runs on a server (a free Google Sheet + Apps Script), so people can't peek at each other's results in their browser.

If the person someone draws hasn't done the wish list step yet, the email says so and a **second email is sent automatically** when they save a list or skip it. If they skip, the email tells the giver the gift is their own choice.

---

## Setup (about 15 minutes, all free)

### 1. Create the backend (Google Sheet + Apps Script)

1. Go to <https://sheets.google.com> and create a **blank spreadsheet** (name it e.g. "Rotaract Secret Santa DB"). **Don't share it with participants** — it holds everything.
2. In the sheet: **Extensions → Apps Script**.
3. Delete the sample code, then paste in the whole contents of `backend/Code.gs`.
4. At the top, change `ADMIN_PASSWORD` to your own password. **Do this only inside Apps Script** — don't commit your real password to GitHub.
5. Click **Save**, choose the function **`setup`** in the dropdown and press **Run**. Google asks for permission (it needs the sheet and email). Click *Review permissions → your account → Advanced → Go to project → Allow*.
6. **Deploy → New deployment → ⚙ Select type → Web app**
   * *Execute as:* **Me**
   * *Who has access:* **Anyone**
   * Click **Deploy** and **copy the Web app URL** (ends with `/exec`).

> If you edit `Code.gs` later: **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**. (The URL stays the same.)

### 2. Connect the website

Open `assets/js/config.js` and paste the Web app URL:

```js
window.APP_CONFIG = {
  API_URL: "https://script.google.com/macros/s/XXXXXXXX/exec"
};
```

### 3. Add the Rotaract logo

Save the logo as **`assets/img/logo.png`** (square, transparent background works best). It appears in the header and browser tab. Until the file exists, the header simply shows no logo.

### 4. Publish on GitHub Pages

1. Create a GitHub repository and upload everything in this folder (you can skip `dev/`).
2. Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**.
3. After a minute your site is live at `https://<your-username>.github.io/<repo-name>/`
   * Participants use that link.
   * You use `…/admin.html` with your password.

---

## Using it

**Admin panel (`/admin.html`)**

| Tab | What it does |
|---|---|
| Participants & draw results | Everyone's contact, wish list, status, **who they give a gift to** and **who gives to them**. Search, filter, edit, reset a draw, remove, export CSV. |
| Add names | Paste one name per line (35 names at once is fine). Optionally `Name, email, phone` — if you add an email, only that email can log in as that person. |
| Settings & message | Event title, **gift budget** (maximum amount, default Rs. 1,000, shown to everyone and in the emails), **pop-up message** shown after drawing (also included in the email), and an on/off switch for the draw. |
| Tools | Resend all emails, reset all draws. |

**Suggested flow:** add names → share the link → (optionally keep the draw switched **off** until everyone has saved a wish list, then switch it **on**) → watch the dashboard.

**Good to know**

* Each person's email is checked on login, so someone else can't open their result. If someone picked the wrong name by mistake, use **Edit** (clear the email) or **Reset draw**.
* The wish list is optional, and people can fill any number of the 5 boxes. Wish lists lock once a person has drawn. **Reset draw** unlocks it.
* Emails come from the Google account that owns the script. Free Gmail can send about **100 emails/day** (Google Workspace much more). For 35 people you'll be well within that, even with follow-up emails.
* The admin password is checked on the server, never exposed in the website files.

---

## Try it on your computer first (optional)

```bash
node dev/dev-server.js        # then open http://localhost:8080  (admin: /admin.html, password: dev-password)
node dev/test-backend.js      # automated checks of the draw logic (300 random 35-person draws)
```

This runs the real `Code.gs` against a fake in-memory sheet. "Sent" emails are printed in the terminal and saved in `dev/outbox/` so you can preview them.

## Files

```
index.html            participant page
admin.html            admin panel
assets/css/style.css  styling (Rotaract cranberry + gold)
assets/js/*.js        site logic  (config.js = your backend URL)
assets/img/logo.png   ← add the Rotaract logo here
backend/Code.gs       the backend (paste into Google Apps Script)
dev/                  optional local test tools
```
