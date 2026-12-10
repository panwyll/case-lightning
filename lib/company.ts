/**
 * The company behind CONVEYi, as it appears on the public pages (privacy, terms, support, security). One place, so a
 * change of address or contact email is one edit.
 *
 * The registered office has to be shown on the website by law (Companies Act trading disclosures, and the
 * E-Commerce Regulations' geographic address), so it is never left blank: change it here when Companies House has
 * the new one (form AD01).
 */
export const LEGAL_ENTITY = 'AIFTRC LTD';
export const COMPANY_NO = '17313284';
export const REGISTERED_OFFICE = '128 City Road, London EC1V 2NX';
export const CONTACT_EMAIL = 'admin@caselightning.co.uk';
/** On the ICO's data protection register as a fee-paying controller. */
export const ICO_REG = 'ZC321194';
export const ICO_REGISTER_URL = `https://ico.org.uk/ESDWebPages/Entry/${ICO_REG}`;
/** Whether the ICO has published the entry yet. Until it has, the security page shows the badge without the number or the link. */
export const ICO_ON_REGISTER = true;

/**
 * Cyber Essentials (the government-backed scheme, assessed by an IASME certification body), shown on the security page,
 * the landing page and the Book A Demo page (app/_components/TrustBadges.tsx). Renewed every year: update when the new
 * certificate is issued. Cyber Essentials, not Plus: never describe it as Plus.
 */
export const CYBER_ESSENTIALS = {
  certificate: '6ce424cc-b0c3-4454-80e9-b25421102002',
  renewalDue: 'December 2027',
  body: 'Support Stack',
  /** The official certification mark from the IASME portal, once saved under public/ (e.g. '/badges/cyber-essentials.png'); our own shield until then. */
  badgeSrc: null as string | null,
  /** The certificate PDF, once saved under public/ (e.g. '/security/cyber-essentials-certificate.pdf'). Until then the badge links to IASME's search. */
  certificateSrc: null as string | null,
  /** IASME's public certificate search (search by company name or certificate number; no deep link). */
  lookupUrl: 'https://iasme.co.uk/cyber-essentials/ncsc-certificate-search/',
};
/** The Outlook add-in's AppSource listing. */
export const APPSOURCE_URL = 'https://appsource.microsoft.com/en-gb/product/office/WA200011627';
