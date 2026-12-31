# Connect Google Calendar & Tasks to Dashboard 2027

This uses a tiny private **Google Apps Script** inside your own Google account. It's free, requires no API keys or Google Cloud setup, and works from your PC (`index.html`), phone, or hosted site.

## Setup (about 3 minutes)

1. Go to [script.google.com](https://script.google.com) and click **New project**.
2. Delete the starter code in `Code.gs` and paste the entire contents of [Code.gs](./Code.gs).
3. *(Optional, recommended)* Set a random value for `SECRET_TOKEN` near the top of `Code.gs` (for example `const SECRET_TOKEN = 'my-random-phrase-2027';`).
4. **Enable Google Tasks:**
   - On the left sidebar, click **`+`** next to **Services**.
   - Select **Google Tasks API** and click **Add**.
5. Click **Deploy → New deployment**:
   - Click the gear icon next to *Select type* → choose **Web app**.
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(only requests with your unguessable URL—and `SECRET_TOKEN` if set—can read/write).*
   - Click **Deploy**, authorize your Google account when prompted *(if you see "Google hasn't verified this app", click **Advanced → Go to ... (unsafe)** since it's your own script)*.
6. Copy the **Web app URL** (ends in `/exec`).
7. In **Dashboard 2027**, click **Google Sync** in the top bar:
   - Paste the Web app URL (and your `SECRET_TOKEN` if you set one).
   - Choose auto-sync interval and two-way task sync preference.
   - Click **Save & Sync Now**.

## Notes

- **Calendar-only quick option:** If you only want Calendar events right now without setting up Apps Script, open Google Calendar → **Settings → Import & export → Export**, extract the `.ics` file, and use **Import `.ics` calendar file** inside the **Google Sync** modal.
- **Updating `Code.gs` later:** After editing `Code.gs`, go to **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy** so your existing `/exec` URL picks up the change.
