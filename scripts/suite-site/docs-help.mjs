// Help pages for kalvoe.com/docs: accounts and billing, requirements,
// shortcuts, troubleshooting and the glossary. Every fact here comes from the
// app code (Survey, Walkthru and the live Plot branch) as of December 12, 2026.
// When an app changes a limit, a message or a key, change it here too.
import { code, esc, link, list, note, p, table } from './docs-layout.mjs';

const MAIL = 'mailto:support@kalvoe.com';
const kbd = (keys) => keys.split(' / ').map((key) => `<kbd>${esc(key)}</kbd>`).join(' / ');
const keyTable = (caption, rows) => table(caption, ['Action', 'Keys'], rows.map(([action, keys]) => [esc(action), kbd(keys)]));
const fixTable = (caption, rows) => table(caption, ['What you see', 'What to do'], rows.map(([message, fix]) => [`“${esc(message)}”`, fix]));
const h3 = (text) => `<h3>${esc(text)}</h3>`;
const b = (label, text) => `<strong>${label}.</strong> ${text}`;

export function accountGuide(apps) {
  return {
    group: 'Help',
    nav: 'Accounts and billing',
    title: 'Accounts, plans and billing',
    desc: 'Sign in once for the suite, see what each plan includes, and manage, cancel or delete your account.',
    sections: [
      ['one-account', 'One Kal Voe account', p(`Survey, Walkthru and Plot share one Kal Voe account. Sign in to Survey with your email and password, Google, or your company’s single sign-on. Walkthru has the same sign-in, with email, Google or Microsoft. In Plot, open <strong>Settings</strong> and choose <strong>Sign in</strong> with the same account.`) +
        p('New passwords need at least 12 characters, with an uppercase letter, a lowercase letter, a number and a symbol, and no spaces. They can’t contain your name or email address.') +
        note('Two-factor sign-in isn’t available yet.'), 'sign in login Google Microsoft SSO password single sign-on'],
      ['without-an-account', 'Use the apps without an account', list([
        b('Survey', 'Choose <strong>Continue without an account</strong> to open a PDF from your device. The file and your marks stay in this browser until you save the document to an account.'),
        b('Walkthru', `Open ${link(`${apps.walkthru.url}/try`, 'Walkthru’s try page')} to mark up a PDF in your browser. Files there stay in this browser, up to 150MB in total.`),
        b('Plot', 'Plot saves jobs in this browser with no sign-in. Sign in when you want to share a Project.'),
      ]) + note('Work kept only in a browser goes away if you clear that site’s data or use a private window. In Plot, use <strong>Settings → Download my jobs as a file</strong> or <strong>Share → Save a copy of this job</strong> to keep a copy.'), 'guest local device browser no sign-up try'],
      ['plans-and-limits', 'What each plan includes', table('Plan limits by app', ['App and plan', 'Limits'], [
        ['Survey Free', '1 project, 5 documents and 100MB of storage. Every markup tool.'],
        ['Survey Pro', 'Unlimited projects and documents, 10GB of storage, survey templates and Excel export.'],
        ['Walkthru Free', '2 active walkthroughs (archived ones don’t count), 1 template, 60 minutes of cloud transcription a month, recordings up to 30 minutes and 2GB of storage.'],
        ['Walkthru Pro', '20 hours of cloud transcription a month, recordings up to 2 hours and 50GB of storage.'],
        ['Plot', 'Free in full while Plot is in early access.'],
        [link('/pricing', 'Kal Voe Suite'), 'All three apps, with each app’s Pro features.'],
      ]) + p(`See ${link('/pricing', 'pricing')} for prices.`), 'free pro limits storage projects documents transcription minutes quota'],
      ['buy', 'Buy a plan and start the trial', list([
        `Choose a product on ${link('/buy', 'the buy page')}, pick monthly or yearly billing and enter your billing email.`,
        'Use the same email you sign in to the apps with. Your plan turns on for the account with that email.',
        'Pay on Stripe’s checkout page. Paid plans start with a 7-day free trial.',
        'Sign in to the app. Walkthru checks for your plan when it opens and when you open <strong>Settings → Subscription</strong>.',
      ], 'ol') + p('Survey Pro can also be bought inside Survey. That in-app trial is for people who haven’t had a Survey subscription or trial before.'), 'checkout trial stripe buy subscribe email'],
      ['manage', 'Change your card or cancel', list([
        b('Survey', 'Open <strong>Settings → Subscription</strong> and choose <strong>Manage Billing &amp; Payments</strong>. Stripe’s billing page opens, where you can update your card or cancel.'),
        b('Walkthru', 'Open <strong>Settings → Subscription</strong> and choose <strong>Manage billing</strong>. For a company workspace, only the owner can manage billing.'),
      ]) + p('After you cancel, your plan stays on until the end of the period you paid for. Then you move to the Free plan. Nothing is deleted. If you have more than the Free plan allows, it stays, but you can’t add more until you subscribe again or make room.'), 'cancel refund card invoice portal downgrade billing manage'],
      ['export-data', 'Download your data', list([
        b('Survey', 'Open <strong>Settings → General</strong> and, under <strong>Your data</strong>, choose <strong>Download my data</strong>. You get one ZIP file with your documents, marks, issues, survey photos and audio, the Walkthru walks you own, the Plot jobs in your Projects, and your account details.'),
        b('Walkthru', 'Open <strong>Settings → General → Account</strong> and, under <strong>Your data</strong>, choose <strong>Download my data</strong>. It’s the same ZIP file as Survey’s, with your Survey, Walkthru and Plot data. To export one walkthrough as a PDF, PowerPoint, Excel node list or .kvjob job file, use its Share menu.'),
        b('Plot', 'Open <strong>Settings → General</strong> and, under <strong>Your data</strong>, choose <strong>Download my data</strong>. It’s the same ZIP file as Survey’s, plus the jobs saved in this browser. Signed out, the button is <strong>Download my jobs as a file</strong> and has only this browser’s jobs. For one job’s .plt file, use <strong>Share → Save a copy of this job</strong>.'),
      ]) + note('Plot jobs kept only in a browser are in the ZIP only when you download it from Plot in that browser.'), 'export download backup data portability zip'],
      ['delete-account', 'Delete your account', p('Survey, Walkthru and Plot share one account. Deleting it in any of them deletes it for all three.') + list([
        b('Survey', `Open <strong>Settings → General</strong>, choose <strong>Delete account</strong>, type ${code('DELETE')} and confirm. Survey cancels billing, then deletes your files, projects, issues, the Walkthru walks you own, the Plot jobs in your Projects with their files, and your login. Documents other people own go back to them. ${link(`${apps.survey.url}/delete-account`, 'Read Survey’s delete account page')}.`),
        b('Walkthru', 'Open <strong>Settings → General → Account</strong>, choose <strong>Delete account</strong> and type your full email to confirm. Shared company content passes to another member of the company.'),
        b('Plot', `Open <strong>Settings → General</strong>, choose <strong>Delete account</strong>, type ${code('DELETE')} and confirm. To keep your jobs, download them first with <strong>Download my jobs as a file</strong>.`),
      ]) + p(`Deleted data leaves live storage right away. Backups are kept for up to 7 days for the database and 6 weeks for files. If you can’t sign in, ${link(MAIL, 'email us')} from the address on the account.`), 'delete remove close account erase privacy'],
    ],
  };
}

export function requirementsGuide(apps) {
  return {
    group: 'Help',
    nav: 'Requirements',
    title: 'Devices, browsers and limits',
    desc: 'Check what each app runs on, what works offline and how large your files can be.',
    sections: [
      ['browsers', 'Browsers and devices', table('Where each app runs', ['App', 'Runs on'], [
        [link(apps.survey.url, 'Survey'), 'The web app on computers, tablets and phones, and an app for Mac and Windows. Use a current version of Chrome, Edge or Safari. On a tablet, any stylus or Apple Pencil draws, and you can add Survey to your home screen.'],
        [link(apps.walkthru.url, 'Walkthru'), 'The web app on phones, tablets and computers, and an app for Mac and Windows. You can install it to your home screen from the browser. Recording needs microphone access, and photos need camera access.'],
        [link(apps.plot.url, 'Plot'), 'The web app in a current desktop browser, and an app for Mac and Windows. The first load is about 5MB. Plot has a phone layout for checking a drawing, but drawing work is easiest on a computer.'],
      ]) + note('The apps don’t block other browsers, but Chrome, Edge and Safari are the ones we test.') + p(`Download the desktop app: ${link(`${apps.survey.url}/desktop-app.html`, 'Survey')}, ${link(`${apps.walkthru.url}/desktop-app.html`, 'Walkthru')} or ${link(`${apps.plot.url}/desktop-app.html`, 'Plot')}. Each one opens, works and keeps your work with no internet, then sends it when you’re back online.`), 'browser chrome edge safari firefox ipad android iphone mac windows phone tablet stylus'],
      ['offline', 'Working without a signal', table('What works offline', ['App', 'Offline'], [
        ['Survey', 'Open a cloud document while connected and choose <strong>Make available offline</strong>. It then opens with no signal, and marks you make sync the next time you’re online. A document you haven’t kept on the device needs a connection to open.'],
        ['Walkthru', 'Recordings save to the device about once a second and upload when the connection is back. Photos and videos wait on the device marked “Waiting to upload”. Open the walkthrough while connected before you go somewhere with no signal.'],
        ['Plot', 'Jobs are saved in the browser, so an open job keeps working without a connection. In a browser, reload the page only when you’re back online. The Mac and Windows app also starts with no connection.'],
      ]), 'offline no signal basement airplane sync upload later'],
      ['file-limits', 'File size limits', table('Largest file each app accepts', ['App', 'Limit'], [
        ['Survey', '50MB per PDF, and 50MB per photo or audio file.'],
        ['Walkthru', '100MB per floor plan (PDF, PNG, JPG or HEIC) and 100MB per audio file. SVG floor plans aren’t supported.'],
        ['Plot', '40MB per plan image and 25MB per attached PDF. A job kept online can be up to 200MB.'],
      ]) + p(`Your plan’s total storage is on ${link('/docs/account#plans-and-limits', 'Accounts and billing')}.`), 'file size limit MB too large upload maximum'],
      ['release-channels', 'Stable and Nightly', p('Each app has a stable release and a Nightly release. Nightly is for our testers and can change from day to day. These guides describe the stable apps, unless a line says Nightly.')],
    ],
  };
}

export function shortcutsGuide() {
  return {
    group: 'Help',
    nav: 'Keyboard shortcuts',
    title: 'Keyboard shortcuts',
    desc: 'The default keys in Survey, Walkthru and Plot. Ctrl on Windows is ⌘ on a Mac.',
    sections: [
      ['help-keys', 'See every key in the app', p(`In Survey and Walkthru, press ${kbd('?')} or ${kbd('Ctrl+/')}. In Plot, press ${kbd('?')} or ${kbd('F1')}. Each app lists the keys its current build knows.`)],
      ['survey-keys', 'Survey', h3('Tools') + keyTable('Survey tool keys', [
        ['Pan', 'M'], ['Select with a box / lasso', 'V / Alt+V'], ['Select text', 'Shift+V'],
        ['Pen / Highlighter', 'P / H'], ['Eraser / Partial erase', 'E / Shift+E'],
        ['Rectangle / Ellipse', 'R / O'], ['Polygon / Polyline', 'G / K'], ['Line / Arrow', 'L / A'],
        ['Counter', 'C'], ['Text / Callout', 'T / Q'],
      ]) + h3('View and edit') + keyTable('Survey view and edit keys', [
        ['Zoom in / out', 'Ctrl+= / Ctrl+-'], ['Fit page / width / height', 'Ctrl+0 / Ctrl+1 / Ctrl+2'],
        ['Pan while held', 'Space'], ['First / last page', 'Home / End'], ['Find', 'Ctrl+F'],
        ['Undo / Redo', 'Ctrl+Z / Ctrl+Shift+Z'], ['Duplicate', 'Ctrl+D'], ['Nudge 10 times further', 'Shift+Arrow'],
        ['Bring forward / send backward', 'Ctrl+] / Ctrl+['], ['Snapping on or off', 'Shift+S'],
        ['Save / Print', 'Ctrl+S / Ctrl+P'], ['Put the tool down', 'Esc'],
      ]), 'survey hotkeys keyboard'],
      ['walkthru-keys', 'Walkthru', keyTable('Walkthru keys', [
        ['Select / Node', 'V / N'], ['Pen / Highlighter / Eraser', 'P / H / E'],
        ['Rectangle / Ellipse', 'R / O'], ['Line / Arrow / Text', 'L / A / T'], ['Pan while held', 'Space'],
        ['Undo / Redo', 'Ctrl+Z / Ctrl+Shift+Z'], ['Select all / Duplicate', 'Ctrl+A / Ctrl+D'],
        ['Fit page / width / height', 'Ctrl+0 / Ctrl+1 / Ctrl+2'], ['Next search match', 'Ctrl+G / F3'],
        ['Snapping on or off', 'Shift+S'], ['Stop drawing or clear the selection', 'Esc'],
      ]) + p('You can give any Walkthru tool your own key. Walkthru saves that choice on the device.'), 'walkthru hotkeys keyboard'],
      ['plot-keys', 'Plot', keyTable('Plot keys', [
        ['Command line', 'Ctrl+K'], ['Undo / Redo', 'Ctrl+Z / Ctrl+Y'], ['Save now', 'Ctrl+S'],
        ['Issue the set to PDF', 'Ctrl+P'], ['Group / Ungroup', 'Ctrl+G / Ctrl+Shift+G'],
        ['Paste in place', 'Ctrl+Shift+V'], ['Fit page / width / height', 'Ctrl+0 / Ctrl+1 / Ctrl+2'],
        ['Zoom to the selection', 'Shift+Z'], ['Find a Block', 'Ctrl+F'],
        ['Next / previous Page', 'Ctrl+PgDn / Ctrl+PgUp'], ['Snap / Ortho', 'F3 / F8'],
        ['Open left panels 1 to 9', 'Alt+1 to Alt+9'],
      ]) + p(`Plot also takes typed tool commands. Type the letters and press ${kbd('Enter')}: ${['L Line', 'W Wall', 'R Rectangle', 'C Circle', 'T Text box', 'D Dimension', 'M Move', 'X Trim', 'O Offset'].map((item) => code(item)).join(', ')}. Many AutoCAD-style aliases work too, such as ${code('PL')}, ${code('REC')}, ${code('TR')} and ${code('CO')}.`), 'plot hotkeys keyboard AutoCAD aliases command'],
    ],
  };
}

export function troubleshootingGuide(apps) {
  return {
    group: 'Help',
    nav: 'Troubleshooting',
    title: 'Troubleshooting',
    desc: 'Find the message you see and what to do about it.',
    sections: [
      ['first-steps', 'Before anything else', list([
        `Check ${link(`${apps.survey.url}/status`, 'Survey’s status page')}. It checks Survey and sign-in every 15 minutes.`,
        'Reload the page. Each app keeps changes it hasn’t saved yet on the device, so a reload doesn’t lose them.',
        'Use the same browser and device you worked on. Work waiting to upload is kept there.',
        `Still stuck? ${link('/support', 'Contact support')} with the app, the message and what you were doing.`,
      ], 'ol')],
      ['sign-in', 'Sign-in', fixTable('Sign-in messages', [
        ['That email and password don’t match.', 'Check the email, or choose <strong>Forgot password</strong> to get a reset link.'],
        ['Confirm your email first', 'Open the link in the email we sent you, then sign in again.'],
        ['Couldn’t reach the sign-in server.', 'Check your connection. If it keeps happening, check the status page.'],
      ]), 'login password reset confirm email'],
      ['survey-issues', 'Survey', fixTable('Survey messages', [
        ['You’ve reached the limit of …', `Archive a project or document you’re done with, or ${link('/buy?app=survey', 'move to Pro')}.`],
        ['Not enough storage.', 'Delete or archive documents you no longer need, or move to a plan with more storage.'],
        ['You’re offline. This document isn’t kept on this device', 'Reconnect to open it. Next time, choose <strong>Make available offline</strong> before you leave the signal.'],
        ['The file couldn’t be parsed.', 'The PDF may be damaged, password protected or not a PDF. Open it in another viewer and save a new copy.'],
        ['Your browser’s storage is full', 'Free space on the device or clear other sites’ data, then reload. Your synced work is safe in your account.'],
      ]), 'survey errors storage limit offline parse corrupt'],
      ['walkthru-issues', 'Walkthru', fixTable('Walkthru messages', [
        ['Microphone access blocked.', 'Allow the microphone for Walkthru in your browser’s site settings, then start the recording again.'],
        ['This walk is already recording in another tab.', 'Stop the recording in the other tab first.'],
        ['No connection. Recording on this device.', 'Keep recording. The audio uploads when the connection is back. Don’t clear the browser’s data until it shows in the walk.'],
        ['Upload failed — check connection.', 'Reopen the walkthrough on the same device when you have a signal. Waiting recordings are listed on the Audio tab.'],
        ['File too large — 100 MB max.', 'Save a smaller copy of the plan, such as only the floors you need.'],
        ['Monthly cloud transcription limit reached for this plan.', `Wait for next month’s minutes, or ${link('/buy?app=walkthru', 'move to Walkthru Pro')}.`],
        ['That stroke could not be saved safely.', 'Reload the walkthrough and draw the mark again. If it repeats, tell us which tool you used.'],
      ]), 'walkthru errors microphone recording upload transcription'],
      ['plot-issues', 'Plot', fixTable('Plot messages', [
        ['Plot can’t save the job file.', 'Plot keeps your changes on the page and keeps trying. Leave the tab open until the save status clears.'],
        ['This job is open in another tab.', 'Close the other tab, or choose to take over editing here.'],
        ['This browser has no room left to save your jobs.', 'Download your jobs as a file from Settings, then free space on the device.'],
        ['A newer Plot saved this file', 'Reload Plot to get the newest version, then open the file again.'],
        ['This is not a Plot job file.', 'Open a .plt file, or import a plan through <strong>New / Import</strong>.'],
        ['That DXF is too big for Plot to open.', 'Save just the floor plan from your CAD program and import that.'],
      ]) + note(`Never open Plot with ${code('?reset')} in the address unless you mean it. It deletes every job saved in that browser.`), 'plot errors save storage DXF file'],
    ],
  };
}

export function glossaryGuide() {
  const terms = (rows) => `<dl class="docs-terms">${rows.map(([term, text]) => `<dt>${esc(term)}</dt><dd>${text}</dd>`).join('')}</dl>`;
  return {
    group: 'Help',
    nav: 'Glossary',
    title: 'Glossary',
    desc: 'The words the apps use, and the trade terms they are built around.',
    sections: [
      ['suite-terms', 'Suite terms', terms([
        ['Kal Voe Suite', 'Walkthru, Plot and Survey under one subscription and one account.'],
        ['.kvjob', 'A job package that carries plans and items between the apps: Walkthru to Plot, Plot to Survey, and Survey back to Plot.'],
        ['Nightly', 'The release of each app that our testers use to try unfinished work.'],
      ])],
      ['walkthru-terms', 'Walkthru terms', terms([
        ['Walkthrough', 'One site walk: its floor plans, Nodes, notes, photos and recordings.'],
        ['Node', 'A numbered point on the floor plan for one finding or item.'],
        ['Category', 'The type of a Node, such as Doors or Cameras, with its own name, color and icon.'],
        ['Template', 'A saved set of Categories you can start a new walkthrough with.'],
      ])],
      ['plot-terms', 'Plot terms', terms([
        ['Job and Project', 'A job’s design is a Project, saved in a .plt file.'],
        ['Page', 'One drawing in the set, with its drawing number and title block.'],
        ['Block', 'A symbol in the Template, such as a camera or a card reader.'],
        ['Device', 'One placed Block, with its tag and its rows in the schedules.'],
        ['Typical', 'A reusable install detail: its parts, how they connect and how the device is installed.'],
        ['Schedule', 'A table built from the drawing, such as the Camera, Door or Cable schedule.'],
        ['Keynote', 'A numbered note placed on the drawing and listed in the Keynotes frame.'],
      ])],
      ['survey-terms', 'Survey terms', terms([
        ['Project and Document', 'A Project holds the PDFs (Documents) for one job.'],
        ['Survey mode', 'The mode for structured site surveys, with templates, Categories and checklist answers.'],
        ['Survey Marker', 'A marker for one item in Survey mode, with its checklist, notes and photos.'],
        ['Space', 'A named area on one or more pages, such as a room or floor.'],
        ['Count marker', 'A marker that adds to a running total of one kind of device.'],
      ])],
      ['trade-terms', 'Trade terms', terms([
        ['Low voltage', 'Building systems that run on low-voltage cabling, such as data, security cameras, access control, intercoms and paging.'],
        ['MDF and IDF', 'The main and intermediate distribution frames: the telecom rooms or closets where cabling for a building or floor comes together.'],
        ['Home run', 'A cable that runs straight from a device back to its closet.'],
        ['Riser diagram', 'A drawing that shows how equipment on each floor connects up and down the building.'],
        ['Shop drawings', 'Drawings the contractor makes to show exactly how the work will be installed.'],
        ['As-built', 'Drawings updated to show what was really installed.'],
        ['Bill of materials (BOM)', 'A list of the parts and quantities a job needs.'],
        ['Title block', 'The box on each sheet with the project, company, drawing number, scale and revision.'],
        ['Service loop (slack)', 'Extra cable left at a device or closet for future moves and terminations.'],
      ]), 'MDF IDF riser home run BOM as-built shop drawing title block slack low voltage'],
    ],
  };
}
