# User guides

## Beauty Advisor

1. Open the MyFOC link and log in with your **mobile number** and **PIN**.
2. **Products**: search by name, code or brand, or scan a barcode, then tap **Add**.
3. **Basket**: change quantities and remove items. The bar shows your total against your AED 150
   allowance.
4. **Review**: the app checks your selection. This takes a few seconds. If you are told to remove
   products, edit your basket and try again.
5. Tap **Submit FOC request** and confirm. Keep the page open until you see your Request ID.
6. **History** shows your past requests and their status.

You can submit one request per month, while the submission window is open. If your request is
*Returned for Correction*, you can submit again. After five wrong PINs your account is locked for 15
minutes; contact MIS if you forget your PIN.

## MIS team (all work is done in Excel)

| Task | What to do in `BA FOC Request.xlsx` |
|---|---|
| Add a BA | Add a row to **BA_Master**: Mobile Number, BA Name, Store, Retailer, Active = Yes, and a PIN in **Set PIN**. The BA ID is filled in automatically. |
| Set or reset a PIN | Type the new PIN (4–8 digits) in **Set PIN**. At the next login it is turned into a hash in **PIN Hash** and the Set PIN cell is cleared. Clear **Failed Logins** and **Locked Until** to unlock an account. |
| Deactivate a BA | Set Active = No. |
| Open a month | Add a row to **Submission_Periods** with Opening Date, Closing Date and Period Status = Open. |
| Products | Edit **ProductMaster**. Active = No hides a product. A new RRP applies to new requests only. |
| Verify requests | Filter **FOC_Requests** on Verification Status = *Requires Verification*. Set Request Status to *Approved*, *Rejected* or *Returned for Correction*, then fill in MIS Remarks, Verified By and Verified Date. |
| Reports | Build PivotTables on **FOC_Requests** (headers) and **tblRequests** (product lines). |
| Allowance and limit | Edit **FOC_Settings**. This table is confidential: do not share the workbook with BAs. |

Rows with Commit State = *Pending* are submissions that did not finish saving. The next submission
cleans them up automatically. Ignore them in reports.
