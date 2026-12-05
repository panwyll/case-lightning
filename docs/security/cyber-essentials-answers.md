# Cyber Essentials answers: Danzell question set (v16.3, April 2026)

Draft answers for the IASME portal (order iasme-43095, bought 4 December 2026). Sources: [cyber-essentials.md](cyber-essentials.md), [the October audit](cyber-essentials-audit.md), and this Mac checked on 4 December 2026.

**⚠ YOU** marks an answer only Peter can give or confirm. **✗ FAILS NOW** marks an answer that would be non-compliant today, with the fix.

## Before submitting

1. **✗ Mac firewall is off** (checked 4 Dec). Turn it on: System Settings → Network → Firewall, plus stealth mode. Needed for A4.1.1.
2. **✗ Daily account is an administrator.** `peteranwyll` is in the admin group. A7.6/A7.7 expect a separate admin account. Fix: create an admin account (for example `admin-peter`), then make `peteranwyll` a standard user (System Settings → Users & Groups).
3. **⚠ MFA on every cloud service** in A2.9 (A7.16/A7.17). An assessor fails any "No". Use an authenticator app, not text messages, where offered.
4. **⚠ Phone(s):** a 6-digit passcode or Face ID, automatic updates on, and the iOS version (A2.8).
5. **✗ Safari opens "safe" files after downloading** (still the default on 4 Dec). Turn it off: Safari → Settings → General → untick "Open 'safe' files after downloading". Needed for A5.8.
6. **⚠ Router:** make and model, admin password changed from the default, and no ports forwarded (A2.5, A4.2).

## A1 Your organisation

| No. | Answer |
|---|---|
| A1.1 | AIFTRC LTD t/a Case Lightning |
| A1.2 | LTD (private limited company) |
| A1.3 | 1 |
| A1.4 | 17313284 |
| A1.5 | 7c Belvedere Grove, London SW19 7RQ |
| A1.5.1 | 9 Arthur Road, Kingston upon Thames KT2 6BA (home office) |
| A1.6 | No |
| A1.7 | Software / SaaS: CONVEYi, a case-management and automation service for UK conveyancing law firms |
| A1.8 | https://caselightning.co.uk ⚠ YOU: confirm the public site address |
| A1.9 | First Time Application |
| A1.10 | Primary: to give confidence to our customers. Secondary: required for a commercial contract ⚠ YOU: if no firm or lender panel has asked in writing, use "to generally improve our security" instead (then A1.10.1 is not needed) |
| A1.11 | Yes ⚠ YOU: skim it first (NCSC "Requirements for IT Infrastructure", v3.3) so this is true |
| A1.12 | No |
| A1.13 | Yes |
| A1.14 | Customer Request (or Internet Search) ⚠ YOU |
| A1.15 | Your choice |
| A1.16 | No (it's free to join the NCSC Early Warning service later) |

## A2 Scope

| No. | Answer |
|---|---|
| A2.1 | Whole organisation |
| A2.3 | Yes: the home office network is the only office network, used at the operational address above |
| A2.3.1 | Yes |
| A2.4 | One network: the home office broadband/Wi-Fi at 9 Arthur Road. Work is done on the company laptop; mobile data is used by the phone when away. |
| A2.4.1 | 1 (the director works from home) |
| A2.4.2 | All company data and services are cloud-hosted and reached over the internet using HTTPS from the company laptop and phone, signing in with MFA. No VPN to an office network, no on-premise servers. |
| A2.5 | ⚠ YOU: router make, model, quantity (for example "1 × BT Smart Hub 2"). The software firewall on the MacBook (macOS Application Firewall) is also a boundary device. |
| A2.6 | 1 × Apple MacBook Pro (Apple M2), macOS 26.4.1 Tahoe |
| A2.6.1 | None |
| A2.7 | None. No servers we manage; hosting is cloud (Vercel, Supabase). |
| A2.8 | ⚠ YOU: for example "1 × Apple iPhone, iOS 26.x". Include any phone that opens work email, GitHub, Slack, Stripe, etc. |
| A2.9 | See the list below |
| A2.10 | Peter Anwyll, Director (responsible for all IT) |

**A2.9 cloud services** (⚠ YOU: remove any you no longer use, add any missing):
Microsoft 365 / Entra ID (Azure app registration, Graph), Google Workspace, GitHub, Vercel, Supabase, Stripe, Resend, Anthropic, Groq, OpenAI, Voyage AI, Meta for Developers / WhatsApp Business, InfoTrack, LEAP, InTouch, getAddress.io, TrueLayer, domain registrar / DNS provider for caselightning.co.uk ⚠ YOU: name it, PayPal (if used for business), Outlook.com / Hotmail (if used for business email).

## A3 Insurance

| No. | Answer |
|---|---|
| A3.1 | Yes |
| A3.2 | Opt-In (free cover with the certificate) |
| A3.3 | ⚠ YOU: the email to send the insurance documents to |

## A4 Firewalls

| No. | Answer |
|---|---|
| A4.1 | Yes: the router firewall at home, plus the macOS Application Firewall on the laptop |
| A4.1.1 | **Yes, only once it has been turned on** (✗ currently off) |
| A4.2 | ⚠ YOU: Yes, if the router admin password has been changed |
| A4.2.1 | On receipt, the router admin password is changed to a unique random password of at least 12 characters, generated and stored in the password manager. The macOS firewall is administered through the Mac's admin account. |
| A4.3 | C: minimum 12 characters, no maximum (⚠ YOU: true for the router password?) |
| A4.4 | Yes |
| A4.5 | Yes |
| A4.6 | Yes. Reviewed in December 2026: no port forwards or inbound rules on the router, UPnP off ⚠ YOU: check UPnP; macOS firewall on with stealth mode and no app exceptions. Reviewed every year at renewal and after any network change. |
| A4.7 | No |
| A4.8 | No inbound connections are allowed. Any future rule would need a documented business reason, be recorded in the IT notes and be reviewed at the yearly review. |
| A4.9 | No (⚠ YOU: check remote management is off on the router) |

## A5 Secure configuration

| No. | Answer |
|---|---|
| A5.1 | Software is installed only from the Mac App Store or vendor-signed installers. Unused apps are uninstalled at a quarterly review, and unused cloud accounts, API keys and integrations are deleted. Mac sharing services (file, screen, remote login) are off. ⚠ YOU: consider removing Steam, CapCut and Anaconda from the work laptop; the assessor may ask about games and unneeded software. |
| A5.2 | Yes. One user account on the Mac (plus the separate admin account once created); unused cloud users removed. |
| A5.3 | Yes |
| A5.4 | Yes: CONVEYi (the web app and the Outlook add-in) gives client law firms access to case data over the internet |
| A5.5 | D (passwordless) or A. Firm users sign in through Microsoft Entra ID (OAuth), so their organisation's MFA and password policy apply, or by a single-use, time-limited email sign-in link. There are no CONVEYi passwords. Client portal links need a one-time code sent to the client. |
| A5.6 | There are no passwords to change. If an account is suspected to be compromised, its sessions are revoked (signed session tokens can be invalidated by rotating the secret), the user is disabled in the firm's team settings, and Microsoft sign-in is blocked at the firm's tenant. |
| A5.7 | A: sign-in link and portal code requests are rate-limited, and codes are single-use and expire |
| A5.8 | Yes. macOS Gatekeeper is on (checked 4 Dec), and Safari's "open safe files after downloading" is off ⚠ YOU: check Safari → Settings → General. Chrome does not auto-open downloads. |
| A5.9 | Yes |
| A5.10 | Mac: Touch ID or a password of at least 12 characters, with the password required immediately after sleep and the display sleeping after 2 minutes. Phone: Face ID or a 6-digit passcode ⚠ YOU |

## A6 Security update management

| No. | Answer |
|---|---|
| A6.1 | Yes. macOS 26.4.1 and iOS 26 are supported, and router firmware gets vendor updates ⚠ YOU |
| A6.2 | Yes |
| A6.2.1 | Google Chrome 158.0.8127.108; Safari 26.4 |
| A6.2.2 | Apple XProtect (built into macOS 26.4.1, XProtect payload version 171) with Gatekeeper |
| A6.2.3 | Apple Mail 16.0; Outlook on the web (browser-based) ⚠ YOU: add any phone mail app, for example iOS Mail or Outlook for iOS with its version |
| A6.2.4 | Microsoft Word 16.115.3; Microsoft Excel 16.115.2; Google Docs/Sheets/Slides (web, always current) |
| A6.3 | No ⚠ YOU: Microsoft 365 licence active? |
| A6.4 | Yes |
| A6.4.1 | Yes. macOS automatic download, install of macOS updates, and security responses are all on (checked 4 Dec); iOS automatic updates on ⚠ YOU |
| A6.4.2 | Not applicable (auto-updates on). The router firmware updates automatically ⚠ YOU, or is checked monthly. |
| A6.5 | Yes |
| A6.5.1 | Yes. App Store auto-update is on; Chrome, Microsoft AutoUpdate and VS Code update themselves. |
| A6.5.2 | Not applicable. Anything without auto-update is checked weekly and patched within 14 days. Code dependencies are covered by Dependabot ⚠ YOU: turn it on in GitHub, and `npm audit`. |
| A6.6 | Yes |
| A6.7 | Not applicable: no unsupported software is in use |

## A7 User access control

| No. | Answer |
|---|---|
| A7.1 | Yes. The director approves every new account (device or cloud) and records it in the access list in the password manager before it is created. Each person gets their own named account. |
| A7.2 | Yes |
| A7.3 | On the day someone leaves, the director disables or deletes their accounts on every service in the access list (Microsoft 365, Google Workspace, GitHub, Vercel, Supabase, Stripe and so on), removes them from shared vaults, and rotates any secrets they had access to. Currently one person; the leaver checklist is documented. |
| A7.4 | Yes: least privilege. Staff get the minimum role per service (for example the read-only production database role for viewing data). Access is reviewed every quarter against the access list. |
| A7.5 | Yes. Administrator access is granted only by the director, only where a role needs it, and is recorded in the access list. |
| A7.6 | ✗ Needs the separate Mac admin account first. Then: "Day-to-day work uses a standard macOS user account; a separate administrator account is used only to install software or change settings (macOS prompts for its credentials). Cloud admin consoles are signed into only when admin work is needed." |
| A7.7 | The daily account is a standard user, so it cannot make admin changes. The admin account is not used for email or web browsing and has no mail profile set up. |
| A7.8 | Yes (the access list in the password manager) |
| A7.9 | Yes (quarterly) |
| A7.10 | Mac: macOS throttles and delays repeated failed sign-ins, and FileVault is on. Cloud services: vendor rate-limiting and lockout, plus MFA. Phone: iOS escalating lockout. |
| A7.11 | A password manager generates unique random passwords of at least 16 characters; MFA on every cloud service; Microsoft and Google block common passwords. ⚠ YOU: name the password manager |
| A7.12 | All passwords are generated and stored in the password manager, never reused, and MFA is required wherever offered. New staff are briefed on NCSC guidance (three random words, no reuse). |
| A7.13 | Yes |
| A7.14 | Yes ⚠ YOU: if any service in A2.9 has no MFA option, answer No and list it in A7.15 |
| A7.16 | ⚠ YOU: Yes, only once MFA is on for every service in A2.9 |
| A7.17 | ⚠ YOU: same as A7.16 |

## A8 Malware protection

| No. | Answer |
|---|---|
| A8.1 | A (anti-malware: Apple XProtect on the Mac) and B (application allow-listing: iPhone apps from the App Store only; Mac apps from the App Store or identified developers under Gatekeeper) |
| A8.2 | Yes. XProtect updates automatically (security responses and system data files on) and blocks known malware from running. |
| A8.3 | Yes. Chrome Safe Browsing and Safari's fraudulent website warning are on ⚠ YOU: check both |
| A8.4 | Yes. iOS allows App Store apps only, and macOS Gatekeeper blocks unsigned apps. |
| A8.5 | Yes. The approved application list is kept with the access list and reviewed quarterly. ⚠ YOU: write the list down (the apps you actually use) |

## Attestation

Yes, but only after Peter has read every answer above. The attestation is signed by the director.
