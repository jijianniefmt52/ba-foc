# Power Automate and Office Script setup

The app talks to one flow, **MyFOC API**. The flow runs the Office Script **MyFOC** inside
`BA FOC Request.xlsx`. All rules, including the confidential limit, run in that script, and the
limit itself is read from the `FOC_Settings` table. Nothing secret is in the website.

## 1. Add the Office Script

1. Open `BA FOC Request.xlsx` in **Excel for the web**.
2. Go to **Automate → New Script**, delete the sample code, and paste the whole of
   `powerautomate/MyFOC-OfficeScript.ts`.
3. Near the top, replace the two placeholder values with long random text (40 or more characters each):
   - `PIN_PEPPER`. It is mixed into every PIN hash. **Do not change it later**: changing it makes
     every PIN stop working, and you would have to set every PIN again.
   - `SESSION_SECRET`. It signs login sessions. Changing it logs everyone out, which is harmless.

   The script refuses to run while the placeholders are still in place.
4. Save the script as **MyFOC**.

Only the script stores these two values, in your OneDrive. Do not put them on GitHub.

## 2. Create the flow

Create an **Instant cloud flow** with these steps:

| Step | Setting |
|---|---|
| Trigger: **When a HTTP request is received** | Who can trigger: **Anyone**. Method: **POST**. Leave the JSON schema empty. |
| Trigger settings | **Concurrency control: On, Degree of parallelism 1**. This stops two submissions from writing at the same time. |
| **Run script** (Excel Online (Business)) | Location: your OneDrive (or SharePoint). Document: `BA FOC Request.xlsx`. Script: **MyFOC**. `payload` = expression `string(triggerBody())` |
| **Response** | Status code **200**. Headers: `Content-Type` = `application/json` and `Access-Control-Allow-Origin` = `*` (or your Pages address, for example `https://yourname.github.io`). Body = the **result** output of *Run script*. |
| **Response** (failure branch) | Under *Configure run after*, run it when *Run script* **has failed or timed out**. Status **200**, the same two headers, and Body `{"ok":false,"error":"The FOC service is temporarily unavailable. Please try again shortly."}` |

Save the flow, then copy the **HTTP URL** from the trigger. That URL is the `VITE_FLOW_URL` value.

## 3. Test

Send this text as the POST body, for example with the flow's *Test* feature or a REST tool:

```json
{"action":"ping"}
```

The reply should be `{"ok":true,...}`.

## Limits and security notes

- *Run script* allows about **1,600 calls per day per user**. Each BA uses roughly 4–6 calls per
  month, so normal use is far below that limit.
- Each call takes **3–10 seconds**. The app shows a waiting message.
- Anyone who opens the website can see the flow URL. Without a valid PIN or session nobody can read
  or change data, because every action checks it. Someone could still flood the URL and use up the
  daily quota. If that happens, regenerate the URL by re-saving the trigger, then update the
  `VITE_FLOW_URL` secret.
- Five wrong PINs lock the account for 15 minutes. The `Failed Logins` and
  `Locked Until` columns show the lock state.
- The Audit_Log never records PINs or session tokens.
