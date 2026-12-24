# Publishing the website (GitHub Pages, free)

1. Create a GitHub repository, for example `myfoc`. It can be private if your plan allows Pages for
   private repositories; otherwise make it public. It contains source code only and no data.
2. Push this folder to the repository. `.gitignore` keeps Excel files, backups and `node_modules` out.
3. In the repository, open **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `VITE_FLOW_URL`
   - Value: the flow HTTP URL (see `POWER-AUTOMATE-SETUP.md`)
4. Open **Settings → Pages → Source** and choose **GitHub Actions**.
5. Push to `main`, or run the workflow manually. The *CI and deploy* workflow then:
   - runs the tests,
   - checks that `powerautomate/MyFOC-OfficeScript.ts` matches the source,
   - builds the site,
   - fails if confidential words appear in it,
   - publishes the site.
6. Share the Pages address (`https://<user>.github.io/myfoc/`) with the BAs. They can use
   *Add to Home Screen*.

## Changing the rules or the script

- Allowance, limit and maximum units are in the `FOC_Settings` table in Excel. Changes
  apply immediately, with no redeploy.
- After changing code in `powerautomate/src/`, run `npm run build:script` and paste the new
  `powerautomate/MyFOC-OfficeScript.ts` into the Excel script. Keep your real `PIN_PEPPER` and
  `SESSION_SECRET` values; do not overwrite them with the placeholders.

## Local development

```
npm install
npm run dev        # demo mode: sample data in the browser, no flow needed
npm test
npm run build      # needs VITE_FLOW_URL set
```

Demo logins (development only): mobile `0501234567`, PIN `123456`.
