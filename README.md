# MyFOC – BA Monthly FOC Portal

A mobile-first web app where Beauty Advisors select their monthly Free-of-Charge (FOC) products
within their allowance. The data lives in the Excel workbook **BA FOC Request.xlsx**.

```
BA phone ──► GitHub Pages (static site, no secrets)
                 │  POST text/plain
                 ▼
          Power Automate flow "MyFOC API"
                 │  Run script
                 ▼
          Office Script "MyFOC" ──► BA FOC Request.xlsx
          (PIN check, sessions, limit rules, saving)
```

- The MIS team works directly in Excel: BAs, PINs, periods, verification and PivotTable reports.
  See [docs/USER-GUIDES.md](docs/USER-GUIDES.md).
- The confidential limit is stored only in the `FOC_Settings` table and is applied only inside the
  Office Script. A CI check confirms that it is not in the website build.

| Folder | Contents |
|---|---|
| `web/` | React app (Vite, Tailwind) |
| `powerautomate/src/` | Script source: `core.ts` (rules), `excel.ts` (Excel access) |
| `powerautomate/MyFOC-OfficeScript.ts` | Generated file to paste into Excel (`npm run build:script`) |
| `tests/` | Rule, security and data tests (`npm test`) |
| `docs/` | Setup and user guides |

Setup: [docs/POWER-AUTOMATE-SETUP.md](docs/POWER-AUTOMATE-SETUP.md), then
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
