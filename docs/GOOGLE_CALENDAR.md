# Google Calendar

ProEdge can connect Google Calendar so study plans and daily tasks follow the student’s real schedule.

## What it does

- Connects with Google OAuth and reads the primary calendar.
- Treats busy events as blocked time between 8:00am and 10:00pm local time.
- Caps each day by questionnaire `hoursPerDay` and the remaining free hours.
- Skips packed days, or keeps them to a short recap only.
- Feeds free windows into Gemini study-plan and calendar generation.
- Optionally writes ProEdge study blocks back to Google Calendar.

Existing Google events are left unchanged unless the student clicks **Add today’s study blocks to Google Calendar**.

## Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or pick a project and enable **Google Calendar API**.
3. Configure the OAuth consent screen. Add the scopes:
   - `openid`
   - `email`
   - `https://www.googleapis.com/auth/calendar.events`
4. Create an OAuth client of type **Web application**.
5. Add authorized JavaScript origin: `http://localhost:5173`
6. Add authorized redirect URIs:
   - `http://localhost:5173/api/calendar/google/callback`
   - `http://localhost:5173/api/auth/google/callback`

### Backend connect (recommended)

In `ProEdge/backend/.env`:

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=http://localhost:5173/api/calendar/google/callback
FRONTEND_ORIGIN=http://localhost:5173
```

Run `npm run init-db` in `ProEdge/backend` so `google_calendar_connections` exists. If the table is missing, the API keeps tokens in memory for the current process.

Onboarding tables and nullable profile columns auto-apply on local/dev startup. Production startup does not migrate them unless `ONBOARDING_SCHEMA_MIGRATE=true`. Expired Calendar OAuth states are deleted on connect, callback, and schema setup.

Start the API and keep `VITE_USE_BACKEND_API=true`. Click **Connect Google Calendar** on Calendar, Study plan, or onboarding.

The existing callback URI stays `GOOGLE_REDIRECT_URI`. After Google returns, ProEdge sends the student back to the page that started the connection (`/onboarding`, `/study-plan`, or `/calendar`). Onboarding restores the saved draft and availability step. Cancelled or failed authorization returns to that same page with a retry option. Google sign-in continues to use `/api/auth/google/callback` and `/login`.

### Browser fallback

If the API has no Google client secret, set this in `ProEdge/.env.local`:

```
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

Restart Vite. The browser GIS popup stores a short-lived access token in session storage.

## Privacy

- Tokens stay on the API (or in the browser session for the fallback), scoped to the signed-in ProEdge account.
- One student’s Google Calendar connection is not visible to another account on the same browser.
- Event titles are used locally to show conflicts and to brief the study-plan prompt.
- Disconnect revokes the current access token and deletes the stored connection.
