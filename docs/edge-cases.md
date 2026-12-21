# Edge cases: what the engine does with the unusual ones

The research behind this is in `docs/eventualities/research/` (building, leasehold, title, parties): about 300 cases, each with how it shows up, what it holds and how it is handled, with sources, as the law stood in December 2026. This file says how each one reaches a case and which steps it gets.

## How an edge case reaches a case

| Route | Where | What a person does |
|---|---|---|
| A reading | `findings.ts`: the title register, the lease, a search, the contract, the offer | Nothing: the document is read and the issue is raised once per case |
| Raise Issue | `CaseQuickActions.tsx` → `record_property_event` / `record_deal_event` / `record_party_event` | Picks what happened and says it in a line |
| A shape | `shapes.ts`, at enrolment or This Case Is Also | Ticks the shape |
| The machine | timers, money, the stage | Nothing |

Each raised issue carries an `event` when it has steps of its own (`issues.ts STEPS_BY_EVENT`), so a listed building is not offered an indemnity and a caution is not handled like a covenant. A reading's event comes from its finding code (`machine.ts FINDING_EVENT`). Acting for the seller (or the owner on a remortgage), an entry uses `<event>_sale` steps where they exist, and otherwise the kind's own steps put to our client.

## Title and the register

| Case | Detected by | Steps |
|---|---|---|
| Possessory / qualified title | `TITLE_CLASS` | `possessory_title`: why not absolute, indemnity, upgrade (UT1), lender |
| Caution against first registration, old caution, inhibition | `CAUTION` | `caution` / `caution_sale`: withdrawal (WCT) or cancellation (CCT/CCD), partner |
| Charging order restriction (Form K) | `CHARGING_ORDER` | `charging_order` / `_sale`: creditor's figure, undertaking, RX4 |
| Anti-fraud restriction (Form LL) | `FORM_LL` | `form_ll`: seller's conveyancer will certify / `_sale`: we identify to that standard |
| Form A, sole surviving co-owner selling | `RESTRICTION_FORM_A` | `form_a_sale`: second trustee by deed |
| Consent or certificate restriction (Forms L/N), defunct company | `RESTRICTION_CONSENT` | `restriction_consent` / `_sale`: who gives it, Companies House check, RX2 fallback |
| Home rights notice | `HOME_RIGHTS` | `home_rights` / `_sale`: release and HR4, occupier waiver |
| Unilateral notice | `UNILATERAL_NOTICE` | `unilateral_notice`: what it protects, removal, partner, indemnity |
| Court order, pending action, freezing / restraint order | `COURT_ORDER` | `court_order`: the order, the registering party's consent, partner, fatal |
| Bankruptcy restriction | `BANKRUPTCY_ENTRY` | `bankruptcy_insolvency` steps: who can sell, clear search |
| Option, pre-emption | `ENCUMBRANCE_RIGHT` | `option_preemption`: release or notice expired; pre-2010 options lapse after 21 years |
| Housing Act 1985 s.157 rural resale covenant | `S157` | `s157_resale`: council consent, buyer's 3-year local connection (a sale in breach is void) |
| Overage / clawback | `OVERAGE` | `overage`: is this sale a trigger, deed of covenant, client told |
| Chancel repair registered on the title | `CHANCEL_NOTICE` | `chancel`: advice, never contact the parish first, indemnity (a search's chancel risk stays on the review) |
| Mines and minerals, manorial rights | `MINES_MANORIAL` | `mines_minerals` |
| Positive covenants, indemnity chain | `POSITIVE_COVENANT` | `positive_covenant`: deed of covenant, fee, arrears |
| Rentcharge (regulated vs estate) | `RENTCHARGE` | `rentcharge`: LFRA 2024 s.113 removed s.121 remedies for regulated rentcharges; estate ones keep them |
| Estate charges (fleecehold) | `ESTATE_CHARGE` | `estate_charge` |
| Freehold with flats let: tenants' right of first refusal | `LTA1987_FIRST_REFUSAL` | `first_refusal`: s.5 notices and service, partner |
| Unregistered land | the title read as unregistered | `unregistered_land` / `_sale` |
| Dissolved company owner | Raise Issue | `proprietor_dissolved`: restore or buy from the Crown |
| Garage / parking on a separate title | Raise Issue | `separate_title` |
| Ransom strip | Raise Issue | `ransom_strip`: highway extent plan, transfer or grant |
| Land across the England–Wales border | Raise Issue | `cross_border`: both councils, price split, SDLT and LTT |
| Adverse possession, lost deeds | Raise Issue | `adverse_possession`, `deeds_lost` |
| Rights of light, party wall award | Raise Issue | `rights_of_light`, `party_wall` |
| HM Land Registry cancels the application | `ap1_cancelled` | `ap1_cancelled`: fresh priority search, re-lodge by a date |
| New title information after the report or after exchange | the title or lease read again | supplementary report, or `late_title_information` |

## Searches

| Case | Code | Steps |
|---|---|---|
| Listed building | `LISTED_BUILDING` | `listed_building`: consent per alteration, no indemnity |
| Agricultural or local occupancy condition | `AGRICULTURAL_OCCUPANCY` | `occupancy_tie`: client qualifies, lender, price |
| Article 4 direction | `ARTICLE_4_DIRECTION` | `planning_designation` (holds nothing) |
| Planning enforcement, breach of condition, stop notice | `PLANNING_ENFORCEMENT` etc. | `planning_enforcement`: no indemnity for live enforcement |
| Mining area | `MINING_AREA` | `mining`: CON29M, ground stability, lender |
| Contaminated land | `CONTAMINATED_LAND` | `contaminated_land` |
| High flood risk | `FLOOD_RISK_HIGH` | `flood_risk`: insurance quote first, Flood Re limits |
| Coastal erosion | `COASTAL_EROSION` | `coastal_erosion` |
| Common land, town or village green | `COMMON_LAND_VILLAGE_GREEN` | `common_land` |
| Public right of way | `PUBLIC_RIGHT_OF_WAY` | `right_of_way` |
| Compulsory purchase | `COMPULSORY_PURCHASE` | `compulsory_purchase` |
| Not on the mains sewer | `DRAINAGE_NOT_CONNECTED` | `private_drainage` |
| Built over a public sewer | `BUILD_OVER_AGREEMENT` | `build_over`: indemnity only before the water company is approached |
| Unadopted road | `ROAD_UNADOPTED` | `unadopted_road`: right of way, upkeep, s.38 bond |

Conservation areas and tree preservation orders stay on the search review (low entries are not issues; `findings.test.ts`).

## Leases

| Case | Detected by | Steps |
|---|---|---|
| Ground rent on a lease granted after 30 June 2022 | `GROUND_RENT_ACT_2022` | `ground_rent_2022`: not payable, deed of variation, exceptions |
| High or doubling ground rent | `GROUND_RENT` | the lender's limit (the assured-tenancy trap closed for long leases under the Renters' Rights Act 2025) |
| Event / exit / transfer fees | `EVENT_FEE` | `event_fee`: the figure on resale, CMA undertakings, written advice |
| Term starting more than 21 years after grant | `REVERSIONARY_LEASE` | `reversionary_lease`: void (LPA s.149(3)) |
| Short lease, below the lender's minimum | `SHORT_LEASE`, `LEASE_BELOW_LENDER_MINIMUM` | `short_lease` steps |
| Seller's s.42 notice / extension in progress | Raise Issue → The Lease | `lease_extension_notice`: assignment, the s.53 six-month deadline |
| Collective enfranchisement under way | Raise Issue → The Lease | `enfranchisement_in_progress`: the 14-day election; BSA protection lost |
| Freeholder or management company dissolved | Raise Issue → The Lease | `freeholder_dissolved`: restore, BVC4, vesting order |
| Breach of lease alleged | Raise Issue → The Lease | `lease_breach` |
| Lease plan does not match | Raise Issue → The Lease | `lease_plan_mismatch` |
| Missing landlord | Raise Issue → The Property | `landlord_missing` |
| Leasehold sale: leaseholder deed of certificate | entering pre-contract | `deed_of_certificate` |
| Park home, retirement, First Homes / discount sale, share of freehold | shapes | `shape:park_home`, `shape:retirement`, `shape:discount_sale`, `share_of_freehold` |

## Building safety and construction

| Case | Detected by | Steps |
|---|---|---|
| Not a qualifying lease (granted after 14 Feb 2022, or owner had more than three homes) | Raise Issue → Building Safety | `bsa_non_qualifying`: uncapped costs advice, lender, fatal |
| Landlord's certificate late or wrong | Raise Issue → Building Safety | `bsa_landlord_certificate`: the 4-week duty |
| Remediation (orders, BSF / CSS, developer contract) | Raise Issue → Building Safety | `bsa_remediation`: what is covered, interim costs, refunds |
| Higher-risk building (18 m / 7 storeys), Gateway 3 | Raise Issue → Building Safety | `bsa_higher_risk`: BSR registration, completion certificate |
| EWS1 / PAS 9980 | Raise Issue → Building Safety | `ews1`: 5-year validity, B2 only with funding |
| RAAC, high alumina cement, mundic, non-standard construction, spray foam | Raise Issue → The Property | `raac_hac`, `mundic`, `non_standard_construction`, `spray_foam` |
| Japanese knotweed, subsidence | Raise Issue → The Property | `knotweed` (RICS 2022 categories), `subsidence` |
| Green Deal, failed wall insulation, oil tank | Raise Issue → The Property | `green_deal`, `failed_insulation`, `oil_tank` |
| Septic tank to a watercourse | Raise Issue → The Property | `septic_discharge` (General Binding Rules) |

## Parties, money and finance

| Case | Route | Steps |
|---|---|---|
| Islamic home purchase plan | shape | `shape:islamic_finance`: structure, SDLT alternative-finance relief |
| Guarantor / joint borrower sole proprietor | shape | `shape:guarantor`: independent advice, ID check |
| Family-assisted mortgage | shape | `shape:family_assist` |
| Bridging loan | shape | `shape:bridging`: exit date, higher SDLT rates and refund |
| HMO or licensed let | shape | `shape:hmo`: licence does not pass, planning use |
| Holiday let | shape | `shape:holiday_let` |
| Overseas entity, client abroad | shapes | `shape:overseas_entity`, `shape:client_abroad` |
| Council care-fees charge | Raise Issue → Money Owed On It | `care_charge` |
| Short sale (negative equity) | Raise Issue → Money Owed On It | `short_sale`: every lender's written consent |
| Lender with its own solicitor | Raise Issue → Mortgage | `separate_lender_solicitor` |
| Tenant in the property, contract race | Raise Issue → The Deal | `sitting_tenant` / `_sale`, `contract_race` / `_sale` |
| Death, capacity, bankruptcy, sanctions, divorce | Raise Issue → Client / Death Or Capacity | the party-event playbooks (`people.ts`) |

## Not built yet

From the research, in rough order of value. Each needs more than a step list:

- **Completion-morning re-screen**: re-run the bankruptcy and sanctions checks on the morning money goes out; a hit stops payment.
- **The 2026 TA6 (6th edition) and TA7 (5th)**: mandatory for CQS firms from 30 March 2026; the forms reader must tell the editions apart.
- **HM Land Registry contractual control reporting**: options, pre-emptions and conditional contracts made from 8 June 2026 are reported from 6 April 2027 by a regulated conveyancer.
- **SDLT roles**: a non-owning joint borrower, an Islamic bank or a bare-trust beneficiary changes who counts as the purchaser; Welsh LTT in full.
- **Building safety facts on the case**: height, storeys, qualifying status and the cap used so far, so one building-safety issue picks its steps itself.
- **Timers** for the s.53 lease extension deadline, the 14-day enfranchisement election, the LISA 90 days and the ATED return.
- **Readers** for the RICS knotweed category on a survey, the mining report's mine entries within 20 m, and a gift or undervalue in the title history.
- **Your First Home** (the 2027 equity loan): no conveyancing pack published yet.

## Law to recheck

The research marks these as uncertain or about to change:
- the exact Renters' Rights Act commencement dates;
- the Commonhold and Leasehold Reform Bill 2026 (not law: a £250 ground-rent cap, forfeiture replaced, commonhold the default);
- the 2026 Remediation Bill (not law);
- LFRA 2024 parts not in force (marriage value, 990-year extensions, estate charges);
- the rights of way 2031 cut-off's repeal;
- the Building Safety Act shared-ownership cap pro-rating.

Each research file ends with its own list.
