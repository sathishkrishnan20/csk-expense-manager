// The text of the in-app guide (the How it works page, opened from Home). Kept as plain data so it can be
// tested and so the wording that depends on the device (iPhone or browser) lives in one place.
export type HelpPlatform = "ios" | "web";

export type HelpBlock = { text: string } | { steps: string[] } | { bullets: string[] };

export interface HelpTopic {
  id: string;
  title: string;
  blocks: HelpBlock[];
}

export function helpTopics(platform: HelpPlatform): HelpTopic[] {
  const web = platform === "web";

  return [
    {
      id: "overview",
      title: "What this app does",
      blocks: [
        {
          text: "A personal app for one person, starting with expenses and growing to the rest of your day-to-day needs (gifts, assets, train alarms). Download your bank statement, import it, and AI sorts each transaction into your own categories. Cash and other payments are added by hand with the + button. Everything is kept on this device, with no account and no server of ours.",
        },
      ],
    },
    {
      id: "start",
      title: "Getting started",
      blocks: [
        {
          steps: [
            "Config > AI: choose Gemini, Claude, ChatGPT or Ollama. For the first three paste your API key; for Ollama enter the address of your Ollama server. Then press Save.",
            "Config > Categories and Payment Modes: check the lists. They are yours to change, and the AI only picks from them.",
            web
              ? "Import (Import in the left menu): choose the CSV or Excel statement you downloaded from your bank."
              : "+ > Import: choose the CSV or Excel statement you downloaded from your bank.",
            "Open Transactions to review. Tap a row to change its category, or use Config > Re-classify Uncategorised after adding categories.",
          ],
        },
        {
          text: "Gemini keys come from Google AI Studio and have a free tier. Claude keys come from the Anthropic Console, and ChatGPT keys from platform.openai.com; both are billed per use, separately from a claude.ai or ChatGPT subscription. Ollama runs open models on your own computer, so it is free and private, but small models are less accurate.",
        },
      ],
    },
    {
      id: "import",
      title: "Importing a bank statement",
      blocks: [
        {
          bullets: [
            "Works with the CSV, XLS, XLSX or PDF statement from your bank, both the PDF emailed to you and the one downloaded from ICICI net banking (UPI narrations are read for the payee and your note). In Mail or Files you can tap a statement, then Share, then CSK Manager.",
            "For a locked PDF, save its password under Config > Statement passwords first. The app tries every saved password, and checks that the balances and totals on the statement add up before saving anything (the downloaded PDF has no totals, so its serial numbers and balances are checked); if they do not, nothing is imported.",
            "A transaction already in the app is skipped, whichever group it is in, so importing an overlapping statement is safe and nothing is in two groups. The summary says which groups hold the skipped ones. A UPI payment is matched by its 12-digit UPI number (and whether it was money in or out); other rows by date, amount, balance and bank narration (spaces ignored). An entry you typed is matched only if you gave it the payment's UPI number (see Adding by hand); a statement that arrives by email also asks about look-alikes (below).",
            "A row you deleted is not added again on its own: the import summary lists such rows and asks. Add them back and categorise restores them into the group you are importing into and asks the AI again (a category you set by hand is kept). Don't add, don't ask again leaves them out of every later import without asking. If you leave the screen without answering, you are asked next time.",
            "Debits go to your expense categories; credits go to the subcategories under Income.",
            "Anything the AI cannot place, an expense or a credit, goes to Others : Uncategorised. It never puts an entry in a category you do not have. Instead it can suggest one: see AI suggestions under Categories and Re-classify.",
            "If an import stops part-way (no internet, wrong key, rate limit), fix the cause and import the same file again: saved rows are skipped and the rest are done.",
            "Bank statement by email: forward the statement your bank emails to your private address (Config > Statements by email, and see Savings). The app collects it when you open it, at most every ten minutes (in a browser only when you tap Check for statements now), and puts it in the group chosen under Bank SMS, or Main. Save the PDF's password under Statement passwords. Transactions already in any group are skipped and ones you deleted are left out without asking. A row with the same amount, in or out, within 3 days of an entry you typed, duplicated or made from the template (not a cash one) is held as a possible duplicate: it is not counted until you tap Same one or Add it, from the line on Home. If the AI cannot be reached the rows are saved in Others : Uncategorised.",
          ],
        },
      ],
    },
    {
      id: "manual",
      title: "Adding by hand",
      blocks: [
        {
          text: web
            ? "Use Credit or Debit in the left menu, fill in the amount, payee and category, and press Add. This is meant for cash and anything that is not in a bank statement."
            : "Tap + then Credit or Debit, fill in the amount, payee and category, and press Add. This is meant for cash and anything that is not in a bank statement.",
        },
        {
          text: 'No time to pick a category? Tick "Categorise later with AI". The entry shows as "Waiting for AI" until you run Re-classify, which sorts many entries in one go.',
        },
        {
          text: "Payments your bank will also report: type the 12-digit UPI reference number (UPI transaction ID or UTR, not the name@bank UPI ID) on your entry, either one you added or one the monthly template made. A statement or bank SMS with that number, in or out the same way, is then not added again, in any group, and the number and Expense or Credit are locked. Put it on the entry that shows the money as your bank does: for money you move into your account, that is the Credit (such as a month group's starting income), not the expense that creates the group.",
        },
        {
          text: "Until the bank has reported it you can correct or remove the number, and deleting the entry frees it. If the number matches but the amount differs, the payment is still not added; the import summary says so, and the number stays unlocked until you correct the amount and import again.",
        },
      ],
    },
    {
      id: "list",
      title: "Adding many entries at once",
      blocks: [
        {
          text: web
            ? "Use Add list in the left menu. Paste rows copied from Excel (a payee and an amount on each line), or choose a CSV or Excel file. Download template gives you a CSV to fill in."
            : "Open the + menu and choose Add list. Paste rows copied from Excel (a payee and an amount on each line), or choose a CSV or Excel file. Download template gives you a CSV to fill in.",
        },
        {
          bullets: [
            "Only Payee and Amount are needed. The template's header row is Payee, Amount, Date, Category, Subcategory, Description; all but Payee and Amount are optional, so a line with only a payee and an amount is complete. The header is always shown above the rows box, so pasting never removes it. Without a header row of your own the columns follow that order; paste your own header row first and its columns can be in any order.",
            "Pick a default date and type for rows that have none, and the group the entries go into. Opened from inside a group, it is already set to that group.",
            "A preview lists every row. Rows with a problem (no amount, an amount of 0, an unknown category or a bad date) are marked and left out; untick any row you do not want, or fix the text and the preview updates.",
            "Rows with no category are saved as Categorise later and the AI places them when you run Re-classify. Date is optional too: rows without one get the date you pick on the screen.",
            "Adding a planned month to Main with future dates and importing the bank statement later counts those rows twice, so add planned lists to a group.",
          ],
        },
      ],
    },
    {
      id: "groups",
      title: "Groups",
      blocks: [
        {
          text: "Everything you have so far is in Main. A group has its own incomes and expenses, for a month, a trip, an event, or a second bank account. Groups are made from an entry: add a credit or debit and tick \"Create a group for this entry\" (below). You can change a group's name, dates and the group it sits under later from its options button.",
        },
        {
          bullets: [
            "Open a group from the Groups strip on Home. It works like Main: the same pages (Overview, Transactions, Charts) in the menu button at the top, the same + button for Credit, Debit and Import, and Main in that menu to go back. Everything you add or import there goes into that group.",
            "When you import, the Import screen shows which group it is going into: every row in the file goes into that group, whether it is an expense, an income or a transfer.",
            "A group's balance is its own incomes minus its own expenses, plus the balances of the groups under it. So a group inside \"Nov Month Expenses\" counts in Nov's balance, and Nov counts in Main's Account Balance. Put salary in Main and everything else in groups, and Main shows what is left. The Income and Expenses cards on a group also include everything under it, so an expense added in a subgroup shows in every group above it, and income minus expenses is the balance. (An entry that created a group counts as an expense in the parent and its opening income counts as income in the group, so both cards include that amount; the balance is unaffected.) The Transactions list of each group shows only its own entries. A group set to \"None (kept separate)\", such as a second bank account, stays out of Main's balance.",
            "Adding an entry? Tick \"Create a group for this entry\" to make a group at the same time, in Main or inside any group. The entry stays where it is and the new group sits under it (a \"Day to day\" entry in Nov Month Expenses can create a Day to day group under Nov). The group is named Category - Subcategory (or the description), starts on the entry's date, ends on the last day of that month, and starts with an income equal to the amount. If the entry is an expense, that income cancels the expense in the group above. If the entry is an income, the group shows the amount to spend, but the group above still counts that money only once (so a ₹2.5 lakh income and a group made from it show ₹2.5 lakh in Main, not ₹5 lakh). Everything is filled in for you and can be changed, and the group can be edited later from its options button.",
            "A transaction is only ever in one group. Importing a statement skips what is already in any group.",
            "To move entries to another group: touch and hold a row in Transactions, tick more rows if you like, tap Move, pick the group and confirm. A moved entry is not added again by a later import. An entry that created a group can be moved, but not into that group; the group itself stays where it is.",
            "Close a group to hide it from Home and the pickers (it stays under Closed and can be reopened). Delete removes the group and its transactions. Closing, reopening or deleting a group does the same to the groups under it, and deleting tells you how many first.",
            "Choose which group the app opens on: on the Groups page tap the home icon on a group (or, in its options, Show on Home). Home, Transactions and Charts then show that group, the + button adds to it, and Main is just another group in the Groups section that you tap to open. Tap the home icon on that group again, or on Main, to go back. If that group is closed or deleted, the app opens on Main.",
            "The Add form also has a Group field, so you can put one entry into a different group (a subgroup too) without opening it first. Added from inside a group, the entry goes into that group.",
            "Pin a group (its options button, or the pin on the Groups page) to show it first in Home's Groups strip, at any depth. A group's own Overview shows its subgroups.",
          ],
        },
        {
          text: "To repeat entries, such as monthly rent or EMIs: touch and hold a row in Transactions (or in a group), tick more rows, use Select all to take everything the filters show, then Duplicate. Choose how many months later, or one date for all; the copies go into the same group unless you pick another. You can change each amount or leave a row out before creating them. If the original entry created a group, each copy can create a new group too: its name (with the new month added), dates and starting income are shown for you to change, and a name that already exists must be changed first. Untick it to copy only the entry. Copies are hand entries; if you duplicate into Main with a future date and import the bank statement later, the real rows are added as well.",
        },
      ],
    },
    {
      id: "gifts",
      title: "Gifts",
      blocks: [
        {
          text: "A record of gold and money your relatives gave at functions (a marriage, a hair offering and so on), and what you gave back at theirs. It is for your information only: Gifts are not transactions and are never part of any balance, group, chart or category. The AI that sorts your transactions never sees them; Ask AI can look at them when you ask it a question about them.",
        },
        {
          bullets: [
            "Open Gifts from the menu: tap the menu button at the top left of Home, then Gifts. It lists every gift like Transactions does, newest occasion first.",
            "Search by name, occasion or what was given (typing a person's name lists everything they gave and received), or filter by occasion and Received / Given.",
            "Add gift: pick the occasion, or choose + New occasion and type its name. A new occasion takes the date you enter as its date, and later gifts in it show that date, locked. To change it, tap Change the occasion date; that moves every gift in the occasion.",
            "Each gift is Received or Given, and one kind of thing: Cash, Gold, Silver or Other. Gold and silver are in grams (or a rupee worth, such as 2000 worth of silver), and you can note the price per gram that day to see what it was worth then. For a gift of two things, such as cash and a ring, add two entries. Save & next keeps the occasion for the next person.",
            "Import list brings in a notebook or sheet in one go. Paste it, or choose a CSV or Excel file: a line with just a name is a heading (an occasion), and the lines under it are a name and a gift (\"Kannaki 3 gram gold\", \"Ramesh 100000Rs\", \"Nisha Bangle\"). You can fix each occasion's name, date and Received / Given, and leave gifts out, before saving. A weight like 1G is read as gold, and a gift it cannot read (such as 1000 or 500) is kept as a note for you to fix.",
            "Gifts are included in Export and in Cloud backup.",
          ],
        },
      ],
    },
    {
      id: "assets",
      title: "Assets",
      blocks: [
        {
          text: "A record of what you own: gold, land, mutual funds and anything else. It is for your information only: Assets are not transactions and are never part of any balance, group, chart or category, and nothing is valued (you note what you paid, not what it is worth now). The AI that sorts your transactions never sees them; Ask AI can look at them when you ask it a question about them.",
        },
        {
          bullets: [
            "Open Assets from the menu: tap the menu button at the top left of Home, then Assets. Search by For, item, lender or description, filter by Type (gold, land...), For (whom it is for) and Item (ring, earring...), and choose Holding, Pledged, Sold, Given in exchange or All.",
            "Add asset: pick the type, then For (whom it is for, such as a child or the wife; optional) and Item (what it is, such as ring, earring, bangle or chain), and, if you want, the quantity, the amount paid, the date and a description. There is no name to type: the piece is called \"For - Item\", for example Thishi - Bangles. Both are dropdowns of your own lists; choose + Add new at the end to type a name that is not there yet, and it joins the list when you save. Gold is in grams (with its purity, 22K for example), land in cent, acre, sq ft or ground, and a mutual fund in units. Add each physical piece as its own entry. Save & next keeps the type and the For for the next one.",
            "Exchange with a shop: when you give old gold to a shop and buy new gold, tap Exchange at the bottom of Assets. Choose the pieces you gave (only gold you hold and have not pledged), then the shop, the date and anything you paid extra, and Save & add bought to enter what you bought in its place. The pieces you gave leave what you hold, but stay on record as Given in exchange. Exchanges (top right of Assets) lists every exchange, newest first: what you gave, what you bought in its place, the grams on each side, whether you got more or less gold, and the extra paid. Undo exchange holds the given pieces again and keeps the new ones.",
            "The first time you open the app after this was added, each old name is split into For and Item: Thishi - Bangles becomes For Thishi, Item Bangles. A name with no dash is split only if it starts with a For that other pieces have; otherwise it all becomes the Item, so check those and correct them. Your old names are kept.",
            "Pledged (adagu): on a gold entry, set Pledged to Yes and enter who it is pledged to; that is the only thing required. The ticket number, the pledged and due dates, the loan amount and a purpose or note are optional. The whole piece counts as pledged and shows in amber on its card, with how many days are left to the due date. When you take it back, set Pledged to No.",
            "On a gold gift you received, Add to assets starts an asset from it with the weight and the giver filled in. A gift can be added only once; after that the gift shows In your assets, and opens it.",
            "Mutual funds, NPS and PF are kept on the Savings page, which reads them from your official statements. An asset of type mutual fund here is a note of what you invested yourself.",
            "Assets, their For and Item lists and the exchanges are included in Export and in Cloud backup.",
          ],
        },
      ],
    },
    {
      id: "savings",
      title: "Savings (mutual funds, NPS and PF)",
      blocks: [
        {
          text: "What you have put into mutual funds, NPS and PF, month by month, and what those holdings are worth. It is for your information only: Savings are not transactions and are never part of any balance, group, chart or category. Nothing is typed in by hand: the figures are read from the official statements you import, on this phone.",
        },
        {
          bullets: [
            "Import statement (bottom of the page) takes a PDF: the CDSL consolidated statement (CAS) for mutual funds, the Protean NPS transaction statement, or the EPF member passbook from the EPFO portal or UMANG. The app recognises which it is. A statement whose own totals do not add up is refused, so nothing wrong is saved. Importing the same statement again, or one that overlaps an earlier one, never adds a month twice.",
            "PDF passwords: the CAS is protected, and so can be the others. They are taken from the passwords you saved under Config > Statement passwords (each is tried in turn), the same as for a bank statement. Add your CAS and NPS statement passwords there.",
            "Contributed each month: one line per month with what went into funds (MF), NPS and PF. MF is the money put into your funds that month, with a stamp duty added (a SIP of 5,999.70 and 0.30 is the 6,000 that left your bank), counted only for months the CAS covers from the first day to the last. NPS and PF are for the month the contribution is for. A dash means no figure yet: import an older statement to fill it in.",
            "Balances: for mutual funds the value, what you invested and each fund's units and NAV; for NPS the value, what was contributed in total and the statement's own return figure; for each PF account the employee, employer and pension (EPS) balances as of its passbook. The pension share is kept apart and is not in the PF total.",
            web
              ? "Today's value: on the iPhone and Android apps the value is the units from your last statement times today's NAV. The web build does not look NAVs up yet, so it shows the value the statements printed."
              : "Today's value: the value is the units from your last statement times today's NAV, looked up from AMFI (funds) and NPS Trust (NPS) when you open the page, at most every few hours, or when you tap Refresh. Nothing about you is sent: both are public files of every fund, downloaded whole. Units you bought after the statement date are not counted until the next statement; the line says which dates the units and the NAV are for. If a NAV cannot be found the statement's own value is shown.",
            "PF accounts: each EPF member ID is its own account, so an old employer's account that has not been transferred sits beside the current one. The passbook is for one financial year, so import the latest for the balance. Nothing about an account is typed in: whether it is Active or Closed, and its usual monthly amounts, are read from the latest passbook (an account is Active when its passbook shows a contribution from the last few months; the usual amounts are its newest month's). Turn Auto-add on for the account you are paid into: each month its usual amount is added as an estimate until a passbook shows the real figure. The switch starts from the month you turn it on; a month it was off for is never filled in later. Importing a passbook always wins: it replaces the estimates it covers with its own figures, and removes an estimate for a month it has passed without listing (the employer did not pay it). An account whose passbook no longer shows a recent contribution becomes Closed and stops adding estimates. Interest is only what a passbook shows; it is never estimated.",
            "Statements by email (Config > Statements by email) gets the monthly mutual fund statement (CAS) in without any tapping. You make a private address on your own domain in the app; a Gmail filter forwards the statement email to it; a free server keeps the PDF; and the app collects and imports it when you open the app or the Savings page, then it is deleted from the server. The PDF stays locked with your PAN and the password never leaves the phone, so the server cannot read it. Setup is in server/README.md. The address is not part of a backup, so after reinstalling the app paste the same address into the box on that screen (you can read it in Gmail under Settings, Filters and Blocked Addresses) and nothing in Gmail or Cloudflare needs to change. The PF passbook is not emailed, so it is still imported by hand.",
            "SIP emails keep the latest month up to date: the CAS only covers whole months, so a fund house's email after each SIP (an account statement PDF from Axis, Mirae Asset, Nippon India or SBI, or the text of the email from ICICI Prudential or Kotak) can be forwarded to the same address. Each purchase is read (fund, date, units, amount) and added to that fund's units and to the latest month, so today's value counts it. The same purchase seen twice, or again in the CAS, is never counted twice: purchases are matched on fund, date and units, and when the next CAS arrives it replaces them for every month it covers. A fund with no email (such as HDFC) simply waits for the CAS. A fund must already be in your last CAS to be recognised.",
            "Each purchase from a confirmation email in the current month also becomes a debit entry (Savings, Mutual Fund) in the group your monthly template marked \"Mutual fund purchases go here\" when it set the month up, so that group's balance shows what really left your bank. It is added by itself, with no tap. Older months are never touched, and the CAS never adds entries: it only corrects the amount of one that is already there. Change an entry and the app leaves it as you made it; delete one and it stays deleted. A month that was not set up from the template gets no entries.",
            "Ask AI can answer questions about your savings. Savings are included in Export and in Cloud backup.",
          ],
        },
      ],
    },
    {
      id: "monthly-template",
      title: "Monthly template",
      blocks: [
        {
          text: "Describe what you want in every month, once, and the app creates it for you. Open Config > Monthly template and add entries, the same way you add a transaction: choose a category, a payee, an amount and the day of the month it falls on. Add them to Main or to a group. To make a group, tick \"Create a group for this entry\" on an entry and give the group a name; the group is made in the place where you added the entry, and you can then add entries to it too. Nothing is built in: you decide all of it.",
        },
        {
          bullets: [
            "Leave an amount empty to be asked for it each month, as for a salary.",
            "A group is made from an entry, as in the main app: tick \"Start the group with this amount as income\" and it begins with the entry's amount to spend. A salary entry in Main can start your month group, and a budget entry inside it can start a day to day group.",
            "Group names must be different from each other, so the month goes in the name. Write {Month} {Year} where you want it, for example \"{Month} {Year} - Savings\"; without it the month is added at the end.",
            "At the start of a month Home shows \"Set up December?\". The preview lists every entry and group in order, and you can change an amount or a day for that month only: the template itself stays as it is. Nothing is created until you press Set up. A month that already has a group you made by hand is not offered.",
            "A day from 29 to 31 uses the last day of a shorter month.",
            "A group made from an entry has two switches, each on for one group at most: \"Mutual fund purchases go here\" (see Savings) and \"Open the app on this group\" (when the month is set up, Home switches to it, so you no longer change it by hand).",
            "Deleting an entry that created a group also removes that group and its entries from the template. Months already set up are not changed.",
            "The template is included in Export and in Cloud backup.",
          ],
        },
      ],
    },
    {
      id: "train",
      title: "Train alarms",
      blocks: [
        {
          text: "Advance booking for a train opens at 8:00 AM, 60 days before the journey, and Tatkal booking opens the day before the journey (10:00 AM for AC classes, 11:00 AM for sleeper and non-AC). Save a journey date and the app works out those dates and sets alarms so you wake up and are ready. Journeys are for your information only: they are not transactions and are never part of any balance, group, chart or category. The AI that sorts your transactions never sees them, and nothing is sent to any server; Ask AI can look at them when you ask it a question about them.",
        },
        {
          bullets: [
            "Open Train alarms from the menu: tap the menu button at the top left of Home, then Train alarms. Add journey: type where you are going, leave the journey date empty until you pick it, choose Advance booking, Tatkal AC or Tatkal Non AC, and set your alarm times. Once the date is picked, the box at the bottom says in plain words when your booking opens and on which day and at what times you will be woken.",
            "Booked: once you have booked the ticket, open the journey and set Booked to Yes. It is locked at No until booking has opened, because a ticket cannot be booked earlier: advance booking opens 60 days before the journey at 8:00 AM, and Tatkal the day before at 10:00 AM (AC) or 11:00 AM (Non AC). Until then the screen tells you when it opens. A journey 72 days away on advance booking stays Not booked until day 60. You can then type the PNR, which is optional: it is 10 digits, and spaces or hyphens between them are fine. A booked journey needs no alarms, so its alarms are cancelled when you save, and its card shows Booked and the PNR in place of the alarm times. Set Booked back to No and the alarms return. A copy made with Duplicate starts as not booked. The Show dropdown at the top of Train alarms lists All journeys, Not booked yet (still ahead and without a ticket) or Booked.",
            "Alarms that were dropped: beside each alarm time of a journey, in the list and on the journey itself, a check means iOS has that alarm set and a cross means it does not. When something is not set, a warning under the journey says so; open it and tap Update to set its alarms again, or tap the button in the warning at the top of the list to set everything that is missing at once. The same warning shows at the top of Home, checked each time you open the app, with a Set again button. Reading real alarms needs the newest installed build; in an older build a check on a real alarm means the app set it at its last try. A time you have just typed has no mark until you save.",
            "Missed the advance booking: if you did not book and advance booking has already opened, open the journey and change Booking to Tatkal AC or Tatkal Non AC. The screen reminds you of this; Tatkal opens the day before the journey, the alarms move to that day, and the old ones are replaced. You can only change Booking while the journey is not booked.",
            "Advance booking opens 60 days before the journey date at 8:00 AM. Tatkal opens 1 day before the journey date: 10:00 AM for AC classes, 11:00 AM for Tatkal Non AC (sleeper and the rest).",
            "The alarm times are yours to edit. A new journey starts with 7:45, 7:55, 7:58 and 8:00 AM for advance booking, 9:45, 9:55, 9:58 and 10:00 AM for Tatkal AC, and 10:45, 10:55, 10:58 and 11:00 AM for Tatkal Non AC. Tap a time to change it, the red cross removes it, Add alarm time adds another (up to 8). They all ring on the booking day. Changing the booking type brings back that booking's usual times.",
            "You also get two notifications for each journey, at 8:00 PM the evening before the booking day and at 7:00 AM on it. Anything already in the past is not set; if the booking has already opened, the screen says so.",
            "Open a journey and tap Duplicate to make a copy for another trip: everything is filled in except the journey date, which you pick.",
            "In the installed app (AltStore) the alarms are real iOS alarms that ring like the Clock app: on the lock screen, with the silent switch on, and when the app is closed. The first save asks iOS to allow alarms. In Expo Go real alarms are not available, so each alarm is set as three notifications a minute apart; a notification is easier to miss on silent or in a Focus mode. The two notifications are always notifications.",
            "Config > Train alarms has a Test alarm in 1 minute button. Use it once to hear what will ring, with the phone locked and on silent, before relying on it for a real booking.",
            "Deleting or changing a journey cancels or replaces its alarms. The alarms are rebuilt from your saved journeys every time the app opens. Journeys that are still ahead are in Export and Cloud backup.",
            "If the installed app stops opening after a week, AltStore needs to refresh it (free Apple ID apps expire after 7 days); open AltStore on a Wi-Fi it can reach your computer on.",
          ],
        },
      ],
    },
    {
      id: "sms",
      title: "Bank SMS (automatic)",
      blocks: [
        {
          text: "The app can add a transaction by itself when your bank sends a UPI payment message, in addition to importing a statement. iOS does not let an app read your messages, so a Shortcut on your iPhone hands each bank message to this app (through the Add bank SMS action), and the app adds the payment the next time you open it. The message text stays on your phone.",
        },
        {
          bullets: [
            "Set it up once in Config > Bank SMS (automatic): follow the steps on that screen to make the Shortcut. It needs the newest build of the app, which has the Add bank SMS action.",
            "Choose which group these entries go to under Add these entries to. If you choose nothing they go to Main.",
            "The app reads UPI messages that have an amount and a 12-digit UPI number. The payment is saved with the UPI number, and the AI gives it a category like an imported row. If the AI cannot be reached (no internet, no key), the payment is still saved, in Others : Uncategorised, and Re-classify categorises it later. Paste a message under Try a message to see how the app reads it.",
            "When you later import your bank statement, the same payment is not added twice. The statement fills in what the message did not have (the full name, the UPI note, the balance), and the AI looks at the payment again with that note, so its category is usually better. A category you chose yourself is never changed.",
            "Only UPI payment messages become entries. A message that is not a UPI payment (a card or ATM message, an OTP) is skipped.",
            "A UPI message the app cannot read (another bank's wording) is listed on that screen so you can send it to be added. Importing a statement still works for everything.",
            "The app works quietly: no pop-ups. If a payment cannot be saved it tries again a few times first. Only if that fails, or a message cannot be read, a red bar appears at the top of Home with what went wrong. Tap it to open Bank SMS, or tap the cross to hide it. Importing your bank statement fills in anything that was missed.",
          ],
        },
      ],
    },
    {
      id: "categories",
      title: "Categories and Re-classify",
      blocks: [
        {
          bullets: [
            "Add, rename or delete categories and subcategories in Config > Categories. Existing transactions keep their old labels.",
            "Each subcategory has a \"What goes here\" box in its edit form. Write the things that belong in it, such as local dish or product names (for example, Chaats: Dikky poori, Panipoori, roadside food). The AI reads it with the names and places entries much better. It is saved in your backup file too.",
            "Config > Re-classify Uncategorised asks the AI again for imported rows left in Others : Uncategorised and for entries waiting for AI.",
            "A category you choose yourself is never changed by the AI. Changing a category on any transaction makes it yours.",
            "When the AI cannot place an entry it also suggests a category and subcategory, for expenses and for credits (credits go under Income). After Re-classify, if some entries could not be placed, the app opens the suggestions straight away with how many were categorised and how many were not. After an import, the result has a Review button. The suggestions are kept only until you close the app, so review them while you are there; anything you leave stays in Others : Uncategorised, and a later Re-classify asks the AI again. When you have answered them all, the screen offers buttons back to Home or Config. For each entry you can change the category and subcategory (pick from your list, or + Add new to type a new name), then Approve, which adds the category or subcategory to your list and files the entry under it, or Reject, which leaves it in Others : Uncategorised. Entries with the same suggestion sit together so you can approve them all at once. If the AI could not place an entry and had no idea where it could go either, it is listed on the same screen under No AI suggestion: choose its category yourself and tap Save. Category and Sub Category are dropdowns of your own list; choose + Add new at the end of either to type a name that is not there yet.",
            "If the AI cannot place a transaction after 3 attempts (the import is the first), it stops asking and moves the transaction to a Couldn't categorise list. Home shows a red card with the count; tap it to choose a category for each one, or find them under Transactions, Filters.",
          ],
        },
      ],
    },
    {
      id: "views",
      title: "Home, Transactions and Charts",
      blocks: [
        {
          bullets: [
            "Home: the group you chose as Home (Main unless you chose another): its balance, incomes and expenses (including the groups under it), the Groups section (pinned groups, Main and your other groups; tap one to open it), and its recent transactions.",
            "Transactions: the entries of the Home group, newest first (the Group filter at the top changes that: tick one or several groups, or All groups, and each row then shows its group; See All on Home always starts on the Home group again). Tap Filters to narrow by date range, credit or debit, category, subcategory, categorised and uncategorised, or Source. Every row shows how the entry first came in: Manual (you added it), Statement (a bank statement import) or Bank SMS (added automatically from a bank message); it is set once and never changes. Tap a row to edit or delete it; the entry also says when and how it was added.",
            "Charts: pick a date range and group your expenses by category, subcategory, payment method or payer. The Group filter at the top chooses which groups are charted: it starts on the Home group, and you can tick several groups or choose All groups.",
          ],
        },
      ],
    },
    {
      id: "ask-ai",
      title: "Ask AI (chat about your data)",
      blocks: [
        {
          text: "Ask AI is a chat for questions about your own data, answered by the AI you chose in Config > AI. Open it from the round sparkle button above the + button on Home (and on a group's overview), or from the menu (inside a group, its menu has its own Ask AI). The Group filter at the top and the Period (this month, last month, last 3 months, this year, all time) decide which spending the AI looks at; the other kinds of data (assets, savings, gifts, train journeys, groups) do not depend on them.",
        },
        {
          bullets: [
            "Where does a purchase go: say what you bought, for example the photo album from a photoshoot, and the AI answers with a category and subcategory from your list when one really fits.",
            "When nothing in your list fits well, the AI does not squeeze it into the closest subcategory. It says where it belongs and proposes a better subcategory (or a new category) with a short description. A card under its answer has Add to my list and Not now. Nothing is added until you tap Add to my list, and no entry is moved; the new subcategory just appears in Config > Categories and in the pickers, and the AI uses its description from then on.",
            "Spending and income: how much you spent on snacks in October, which snacks, what you paid a shop, how months compare, or what you could cut down. The totals are worked out by the app from your entries, exactly; the AI does not add the numbers up itself.",
            "Assets, savings, your monthly template, gifts, train journeys and groups: what you pay every month and on which day, how much gold you have and what is pledged, how much you put into NPS this year and what your funds are worth, what was received at the marriage and from whom, when booking opens for your next journey, how a group stands. Each new part of the app is added to Ask AI as it is built.",
            "Gold and silver rates: ask for today's gold rate in Nagercoil, the IBJA gold or silver rate, or how the price moved over the last few days. The AI reads them from the same sources as the Gold & Silver Rates page, so it needs the internet; if a source cannot be reached it says so instead of guessing.",
            "Adding by chat: say or type what to add, such as “Add an expense of ₹250 for tea”, “Add a train journey Chennai to Madurai on 20 Feb 2027”, “Priya's marriage: Kannaki gave 8 grams of gold” or “I bought a 3.5 g gold ring for Thishi”. The AI asks only for what is missing, then shows a card with exactly what will be saved. Nothing is written until you tap Save; Cancel drops it, and to change something just tell the AI and it shows a new card. The AI picks the category from your own list for an expense; when none clearly fits, the entry is saved to be filed later. Without typing, use the microphone key on the iPhone keyboard to speak. You can add expenses and income, train journeys (their alarms are set when you save), gifts and assets (a pledge is added on the Assets page).",
            "Under an answer, Looked at: shows which kinds of data the AI used.",
            "Chat history: every chat is saved on this phone as you go. Tap History (next to New chat) to see your past chats, newest first, and tap one to read it and carry on from where it ended; a card that was never saved there is shown as Not saved and cannot be saved later. Each chat is removed 30 days after its last message, when you open the app, and you can delete one chat, or all of them, from the History page. Chats are not part of the backup file and never leave the phone, except that the AI you chose sees the last 12 messages of the chat you carry on with. New chat starts a fresh one; the old one stays in History. Only the last 12 messages go with each question.",
            "Privacy: your data goes to the AI you chose in Config > AI, so what that company does with it is set by its own settings (for example your Google account's settings for Gemini), which this app cannot change. For full privacy choose Ollama, which runs on your own computer so nothing leaves your network. There are no switches for what the AI may look at: you are the one asking, so it can look in any part of your data that your question needs, and only what it asks for is sent.",
          ],
        },
        {
          text: "What is sent: with every question, your question and the last messages of the chat, your category names and descriptions, and a list of what the AI may look up (expenses, assets, savings, gifts, train journeys, groups and gold and silver rates). That first request holds none of your data. The AI then asks the app for what it needs, for example the total for a subcategory and month, and only what those lookups return is sent to it (single payments come with their date, amount, category, payee, payment method, description and UPI note, never more than 50 at a time). Bank narrations, UPI ids and account ids are never sent. If a model cannot follow this way of asking, the app instead sends a summary of your expenses and the newest entries (600, or 100 with Ollama). It needs the internet for Gemini, Claude and ChatGPT, or to reach your computer for Ollama.",
        },
      ],
    },
    {
      id: "storage",
      title: "Where your data is stored",
      blocks: [
        {
          text: web
            ? "Your transactions, categories and payment modes are stored in this browser, in a private database for this web address. They are not uploaded anywhere unless you use Cloud backup. Clearing this site's data in the browser deletes them, and the phone app and other browsers have their own separate copies. Use Export and Import, or Cloud backup, to move data or keep a copy."
            : "Your transactions, categories and payment modes are stored in a database file inside this app on your iPhone. They are not uploaded anywhere unless you use Cloud backup. Deleting the app deletes them. Use Export and Import, or Cloud backup, to keep a copy or to move data to another device.",
        },
        {
          bullets: [
            "Amounts are kept exactly, in paise, in rupees only.",
            "There is no account, login, analytics or tracking.",
          ],
        },
      ],
    },
    {
      id: "leaves",
      title: "What leaves this device",
      blocks: [
        {
          text: "Only the AI requests. When the app categorises, it sends the amount, payee, UPI id, note and bank narration of the transactions being sorted (or the payee and description of a hand entry) to the AI you chose: Google for Gemini, Anthropic for Claude, OpenAI for ChatGPT, or your own computer for Ollama. Nothing else is sent. Your balance and the rest of your data are never included. The Ask AI chat sends more, but only when you ask a question there: your question, your category names, and whatever the AI asks the app to look up (totals and lists of your expenses, assets, savings, gifts, train journeys and groups, and single payments with their date, amount, category, payee, payment method, description and UPI note). Bank narrations, UPI ids and account ids are never sent. The cloud AIs need internet; Ollama needs to reach your computer.",
        },
        {
          text: "Only one AI is used at a time: the one selected in Config > AI. Each keeps its own key and model, so you can switch between them, and the app never falls back to another one on its own. Every transaction records the model that labelled it.",
        },
      ],
    },
    {
      id: "key",
      title: "Is my API key safe?",
      blocks: [
        {
          text: web
            ? "Reasonably, with one limit. The key is encrypted with a passkey (Touch ID, Windows Hello or your device PIN) before it is saved in this browser, so someone who copies this browser's files cannot read it. After you reload the page, press Unlock with passkey once to use it. It needs a recent Safari or Chrome."
            : "Reasonably, with one limit. The key is kept in the iPhone Keychain, which is encrypted and protected by your device passcode, so other apps cannot read it.",
        },
        {
          bullets: [
            "It is never written to the app's database and never included in an export.",
            "There is no server of ours: the key goes only to the provider you chose (Google, Anthropic or OpenAI), with each categorising request. Ollama needs no key.",
            web
              ? "The limit: malware or a malicious browser extension running on your computer while the key is unlocked could still read it. This app cannot prevent that."
              : "The limit: if someone knows your passcode, or the phone is compromised, the key could be read.",
            "Use a separate key for this app with a low spend limit (Claude) or on the free tier (Gemini). If you lose the device or suspect a leak, delete the key in the provider's console and make a new one.",
            web
              ? "If the passkey is deleted from your device, the saved key cannot be read any more: use Forget saved key and enter it again."
              : "Removing the key: clear the field in Config > AI and press Save key.",
          ],
        },
      ],
    },
    {
      id: "backup",
      title: "Backup, export and import",
      blocks: [
        {
          bullets: [
            "Config > Export and Import > Export saves everything (transactions, groups, gifts, assets, upcoming train journeys, categories, payment modes) as one CSV file" +
              (web ? ", downloaded by the browser." : ", using the share sheet (Save to Files, AirDrop)."),
            "Open it in Excel: your transactions are on the left, then your category list, then your payment modes, then your groups, then your gifts, then your assets, then your upcoming train journeys, separated by empty columns. Each transaction's Group Id says which group it belongs to. Keep the column headings as they are.",
            "Import adds whatever is missing from such a file. It never changes or removes what is already here, so it is safe to run twice. You can add rows in Excel before importing; leave Category and Subcategory empty to have the AI fill them in later.",
            "Your API key is not part of the file. Enter it again on the new device.",
            "Export now and then, or use Cloud backup below. Export is also how you move data between the phone and a browser.",
            "Config > Cloud backup and restore keeps encrypted copies on a free backup server: at most one per day, and as many as you choose under Copies to keep (7 to begin with, up to 30). A copy is removed only when a newer one is saved, never just because time has passed. Back up now saves one; a second backup the same day replaces that day's copy; if nothing changed nothing is sent. The first backup makes a recovery code and shows it; write it down. Each copy is encrypted on this phone before it is sent, so the server cannot read it and holds no name, email or phone number.",
            "Back up automatically (off until you turn it on; not in a browser) does this by itself a few seconds after you open the app or come back to it, if something changed. It cannot run while the app is closed. If it fails, the reason is shown on the same screen. An app with nothing in it is never backed up.",
            "To get a copy back, choose Restore from cloud, type the recovery code, tap Show copies and pick a date. Restore only adds what is missing: it never changes or removes anything, so it does not undo a wrong edit, move or delete. A phone with no recovery code takes the one you typed, so its backups carry on among the same copies; a phone that already has another code asks which to use.",
            "Keep the recovery code away from this phone (a password manager or paper). Without it nobody can open your cloud copy, and anyone who has it can. You can show the code again on the phone that made it. The cloud icon on that screen deletes every cloud copy and turns automatic backup off.",
          ],
        },
      ],
    },
    {
      id: "trouble",
      title: "If something goes wrong",
      blocks: [
        {
          bullets: [
            '"Add your AI API key in Config": save a key under Config > AI first' + (web ? ", and unlock it if asked." : "."),
            "Import stopped or some rows were not saved: usually no internet, a wrong key, or the provider's free-tier limit. Wait or fix the key, then import the same file again.",
            "Many transactions in Others : Uncategorised: add categories that match your spending, then run Re-classify. Payees that are private people, with no note, often cannot be placed.",
            "A category looks wrong: tap the transaction and change it. The AI will not overrule you.",
            'Added categories since, and want the AI to try an entry again? Tap the entry, set Category to Others and Sub Category to "Recategorise with AI", then run Re-classify. If the AI still cannot place it, it goes back to Others : Uncategorised.',
          ],
        },
      ],
    },
  ];
}
