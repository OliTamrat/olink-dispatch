// Generated from Legal's draft (dispatchPrivacy). Do not edit by hand: the text is Legal's, word for word.
import type { LegalBlock } from "./types"

export const dispatchPrivacy: LegalBlock[] = [
 {
  "k": "eyebrow",
  "t": "OLINK DISPATCH · PRIVACY"
 },
 {
  "k": "title",
  "t": "Privacy Policy"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Olink Dispatch: the website, the web dashboard, the Olink Dispatch app and the Olink Driver app",
    "b": false
   }
  ]
 },
 {
  "k": "facts",
  "rows": [
   [
    "COVERS",
    "olinkgo.us, the web dashboard at dispatch.olinkgo.us, the Olink Dispatch app and the Olink Driver app"
   ],
   [
    "CONTACT",
    "support@olinkgo.us"
   ]
  ]
 },
 {
  "k": "updated",
  "t": "Last updated: 16 December 2026"
 },
 {
  "k": "h2",
  "t": "1 Who we are and what this policy covers"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Olink Dispatch is made by Olink Technologies LLC, a Maryland limited liability company at 14823 Cross Valley Rd, Burtonsville, MD 20866 (\"Olink\", \"we\", \"us\"). Olink Dispatch helps small trucking companies (\"carriers\") run their dispatch office. This policy covers:",
    "b": false
   }
  ]
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "Our website",
     "b": true
    },
    {
     "t": " at olinkgo.us.",
     "b": false
    }
   ],
   [
    {
     "t": "The web dashboard",
     "b": true
    },
    {
     "t": " at dispatch.olinkgo.us, used by carrier owners and office staff.",
     "b": false
    }
   ],
   [
    {
     "t": "The Olink Dispatch app",
     "b": true
    },
    {
     "t": ", the phone app for owners and office staff.",
     "b": false
    }
   ],
   [
    {
     "t": "The Olink Driver app",
     "b": true
    },
    {
     "t": ", the phone app for the carrier's drivers.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Olink Dispatch is a business service. The carrier decides which drivers, staff and connected accounts to add, and most of the information in it belongs to the carrier. For that information we act on the carrier's behalf and follow its instructions. For information we need to run our own business, such as sign-up, billing and support, we decide how it is used.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "2 Accounts"
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "Carrier account.",
     "b": true
    },
    {
     "t": " Company name, MC and DOT numbers, the owner's name, email address and phone number, and the plan chosen.",
     "b": false
    }
   ],
   [
    {
     "t": "Office users.",
     "b": true
    },
    {
     "t": " Name, email address, role (for example owner, dispatcher or accountant) and password. We store passwords only as a salted hash (bcrypt); we cannot read them.",
     "b": false
    }
   ],
   [
    {
     "t": "Drivers.",
     "b": true
    },
    {
     "t": " The carrier enters each driver's name and mobile phone number, and may add an email address, commercial driver's licence number, state and expiry date, medical card expiry date, preferred language (English or Spanish), ELD driver number, how the driver is paid and notes. For pay statements we keep only the type of taxpayer number and its last four digits, never the full number.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Drivers sign in with a 6-digit code sent by text message to their phone number. We use Twilio Verify to send and check the code.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "3 Driver location"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Carriers use Olink Dispatch to see where their drivers and loads are. We get a driver's location in three ways:",
    "b": false
   }
  ]
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "From the Olink Driver app.",
     "b": true
    },
    {
     "t": " While the app is open on the screen and the driver has allowed location access, the app sends the phone's position, with its accuracy, heading and speed, about once a minute. The app does not collect location when it is closed or in the background. The phone also uses its position on the phone itself, without sending it to us, to tell when the truck is moving, so the app can keep the driver from typing while driving.",
     "b": false
    }
   ],
   [
    {
     "t": "From text messages.",
     "b": true
    },
    {
     "t": " A driver can text an update, such as \"at the shipper in Dayton\", to the carrier's Olink Dispatch number. We read the message, find the place it names, and record that as the driver's location.",
     "b": false
    }
   ],
   [
    {
     "t": "From an ELD.",
     "b": true
    },
    {
     "t": " If the carrier connects its electronic logging device account (Motive, Samsara or Ezlogz), we receive the truck's position and the driver's hours-of-service status from it.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "We keep each driver's latest position, replacing it each time a new one arrives. We keep the history of past positions for 90 days and then delete it automatically. The driver can turn off location access at any time in the phone's settings.",
    "b": false
   }
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "The carrier's office staff can see the location of the carrier's own drivers on the fleet map. Expected arrival times worked out from a driver's location can be shared with the broker for that load (see section 6).",
    "b": false
   }
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Drivers may also use a driver web page at driver.olinkgo.us, which asks the browser for location in the same way.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "4 Connected mailboxes"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "A carrier connects the mailbox its dispatch office uses for broker email. It can be a Gmail account, an Outlook or Microsoft 365 account, or another mailbox that supports IMAP and SMTP, such as Yahoo or iCloud.",
    "b": false
   }
  ]
 },
 {
  "k": "h3",
  "t": "What we read"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "We read the emails that arrive in that mailbox: sender, recipients, subject, date, the message text and the names and types of attachments, and we open attachments such as rate confirmations to read the load details. We use them to recognise broker emails, sort them by type (load offer, rate confirmation, check call, information request, document request or other), check the sender, look for signs of fraud, pull out load details and draft or send replies. For Gmail, Google tells us when new mail arrives; Outlook and other mailboxes are checked for new mail every few minutes.",
    "b": false
   }
  ]
 },
 {
  "k": "h3",
  "t": "What we keep"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "For each email we process, we keep the sender, recipients, subject, date, the full message text, the type we gave it and the load details we pulled out. The carrier's office staff see these in the dashboard and the Dispatch app. We keep them while the carrier's account is open.",
    "b": false
   }
  ]
 },
 {
  "k": "h3",
  "t": "What we send"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "We send replies from the carrier's own address. Replies to information requests, check calls and document requests are sent automatically. Every other reply, including every load offer and anything about a rate, is sent only after someone in the carrier's office approves it.",
    "b": false
   }
  ]
 },
 {
  "k": "h3",
  "t": "How we keep the connection"
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "Gmail and Outlook:",
     "b": true
    },
    {
     "t": " the carrier signs in with Google or Microsoft and allows Olink Dispatch to read, send and organise mail. We never see the password. We keep the access token Google or Microsoft gives us, encrypted (AES-256-GCM).",
     "b": false
    }
   ],
   [
    {
     "t": "Other mailboxes:",
     "b": true
    },
    {
     "t": " the carrier gives us the mailbox address, server details and password or app password. We keep the password encrypted (AES-256-GCM) and use it only to read and send mail for the carrier. We suggest using an app password where the provider offers one.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "The carrier can disconnect a mailbox at any time in the dashboard settings, and can also remove Olink Dispatch's access in its Google or Microsoft account settings.",
    "b": false
   }
  ]
 },
 {
  "k": "h3",
  "t": "Information from Google"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Olink Dispatch's use and transfer of information received from Google APIs follows the Google API Services User Data Policy, including its Limited Use requirements. In particular, we use Gmail data only to provide the dispatch features the carrier uses; we do not use it for advertising, we do not sell it, we do not use it to train AI models, and our staff read it only with the carrier's permission, for security, or where the law requires.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "5 AI processing"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Olink Dispatch uses Google Gemini, Google's AI service, to:",
    "b": false
   }
  ]
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "sort broker emails by type and draft replies;",
     "b": false
    }
   ],
   [
    {
     "t": "read rate confirmations and pull out load details;",
     "b": false
    }
   ],
   [
    {
     "t": "compare a load offer with the carrier's own lane history;",
     "b": false
    }
   ],
   [
    {
     "t": "understand drivers' text messages; and",
     "b": false
    }
   ],
   [
    {
     "t": "write short summaries of the carrier's week for office staff, and daily briefs for drivers.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "To do this we send Google the text of the email or document concerned and the carrier's own details the task needs. Google processes it under its terms for the paid Gemini API, which do not let Google use it to improve its products. Olink does not use carrier data or email to train AI models. Driver pay, settlements and pay statements are worked out from the carrier's records, never by AI.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "6 Loads, money and other business records"
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "Loads and brokers.",
     "b": true
    },
    {
     "t": " Pickup and delivery details, rates, commodity, reference numbers, status changes, the assigned driver and truck, broker companies and their contacts, and the carrier's notes.",
     "b": false
    }
   ],
   [
    {
     "t": "Documents.",
     "b": true
    },
    {
     "t": " Rate confirmations, bills of lading, proof-of-delivery photos, fuel receipts and other files that the carrier or its drivers upload or that arrive by email. Drivers can take or attach photos in the app; the app uses the camera or photo library only when the driver chooses to.",
     "b": false
    }
   ],
   [
    {
     "t": "FMCSA checks.",
     "b": true
    },
    {
     "t": " When a broker is saved or emails the carrier, we look up the broker's MC or DOT number in the Federal Motor Carrier Safety Administration's public records and keep the result and any change we notice.",
     "b": false
    }
   ],
   [
    {
     "t": "Load board searches.",
     "b": true
    },
    {
     "t": " When office staff search for loads, we send the lane, dates and equipment to the connected load board (currently Warp Freight) and keep the results for a short time. An offer to a broker is sent from the carrier's mailbox only after someone approves it.",
     "b": false
    }
   ],
   [
    {
     "t": "Invoices.",
     "b": true
    },
    {
     "t": " Invoices, payment follow-ups and factoring packets the carrier prepares. If the carrier connects QuickBooks Online, we send the broker's name and billing email, the invoice lines and payments to the carrier's QuickBooks company when someone asks, and read back invoice balances. We keep the QuickBooks company number and Intuit's access token, encrypted.",
     "b": false
    }
   ],
   [
    {
     "t": "Driver pay.",
     "b": true
    },
    {
     "t": " Settlements, deductions, fuel advances and pay statements, from the pay terms the carrier enters.",
     "b": false
    }
   ],
   [
    {
     "t": "Office staff pay.",
     "b": true
    },
    {
     "t": " If the carrier uses it, each staff member's worker type (1099 or W-2), salary, hourly rate or commission, and pay records. Olink records pay; it does not pay anyone or withhold tax.",
     "b": false
    }
   ],
   [
    {
     "t": "Fleet records.",
     "b": true
    },
    {
     "t": " Trucks, trailers, maintenance, costs, fuel purchases and the miles driven in each state for IFTA.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Automatic replies to check calls can include the load's status, its expected arrival time and the assigned driver's name.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "7 Messages, devices and technical information"
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "Notifications.",
     "b": true
    },
    {
     "t": " If you allow notifications, the app registers a notification token for your phone so we can tell you about new loads, approvals and alerts. Notifications go through Expo and Apple or Google.",
     "b": false
    }
   ],
   [
    {
     "t": "Email notices.",
     "b": true
    },
    {
     "t": " We send account and approval notices by email from dispatch@olinkgo.us, through Resend.",
     "b": false
    }
   ],
   [
    {
     "t": "Text messages to drivers.",
     "b": true
    },
    {
     "t": " We text drivers only after they agree, keep a record of that agreement, limit how often we text, and stop when a driver replies STOP.",
     "b": false
    }
   ],
   [
    {
     "t": "Crash reports.",
     "b": true
    },
    {
     "t": " The phone apps send crash reports and performance data to Sentry: device model, operating system, app version, what the app was doing and a picture of the screen at the moment of the crash.",
     "b": false
    }
   ],
   [
    {
     "t": "Server logs.",
     "b": true
    },
    {
     "t": " Our servers record requests, including IP address, time and browser or app details, to keep the Service secure and fix problems. We keep a record of actions taken in each account, including actions the Service takes on its own.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "We do not use advertising identifiers, and we do not track you across other companies' apps or websites.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "8 Who we share information with"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "We do not sell personal information and we do not share it for advertising. We share it only:",
    "b": false
   }
  ]
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "Within the carrier.",
     "b": true
    },
    {
     "t": " Office users see the carrier's data according to their role. Drivers see their own loads, documents and pay records.",
     "b": false
    }
   ],
   [
    {
     "t": "With the people the carrier deals with,",
     "b": true
    },
    {
     "t": " when the carrier uses the Service to do so: replies, invoices and offers go to brokers, and factoring packets to factoring companies, from the carrier's own mailbox.",
     "b": false
    }
   ],
   [
    {
     "t": "With the carrier's connected accounts,",
     "b": true
    },
    {
     "t": " such as QuickBooks Online, as described above.",
     "b": false
    }
   ],
   [
    {
     "t": "With our service providers,",
     "b": true
    },
    {
     "t": " listed below, who handle information for us only to provide their service.",
     "b": false
    }
   ],
   [
    {
     "t": "Where the law requires,",
     "b": true
    },
    {
     "t": " for example a valid court order, or to protect people's safety, the Service or our rights.",
     "b": false
    }
   ],
   [
    {
     "t": "If Olink Dispatch is sold or merged,",
     "b": true
    },
    {
     "t": " to the new owner, who must keep to this policy.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "table",
  "head": [
   "SERVICE PROVIDER",
   "WHAT THEY DO FOR US"
  ],
  "rows": [
   [
    "Supabase (on Amazon Web Services, US East)",
    "Database and document storage"
   ],
   [
    "Google Cloud (US East)",
    "Runs our servers, receives new-mail alerts from Gmail, keeps our keys"
   ],
   [
    "Vercel",
    "Hosts the website and the web dashboard"
   ],
   [
    "Google Gemini",
    "AI processing (section 5)"
   ],
   [
    "Google Maps Platform, Trimble PC*MILER, OpenRouteService",
    "Addresses, truck routes, distances and arrival times"
   ],
   [
    "Twilio",
    "Text messages and driver sign-in codes"
   ],
   [
    "Resend",
    "Email notices"
   ],
   [
    "Expo, Apple and Google",
    "Phone notifications"
   ],
   [
    "Sentry",
    "Crash reports from the phone apps"
   ],
   [
    "Stripe",
    "Subscription payments. Card details go to Stripe; we never see the full card number."
   ],
   [
    "Motive, Samsara, Ezlogz",
    "ELD location and hours, if the carrier connects them"
   ],
   [
    "Warp Freight",
    "Load board search"
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "We also look up public broker records from FMCSA and weather alerts from the National Weather Service; we send them only the broker's number or a location.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "9 Where information is stored"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Our database, files and servers are in the United States. Some service providers, such as Google Gemini, Sentry, Expo and Resend, may process information in other countries.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "10 How long we keep information"
 },
 {
  "k": "table",
  "head": [
   "INFORMATION",
   "HOW LONG"
  ],
  "rows": [
   [
    "Driver's latest position",
    "Replaced by each new position; deleted with the driver's account"
   ],
   [
    "Driver location history",
    "90 days, then deleted automatically"
   ],
   [
    "Emails we processed",
    "While the carrier's account is open or the period Olink decides"
   ],
   [
    "Loads, documents, invoices, pay and fuel records",
    "While the carrier's account is open"
   ],
   [
    "A driver the carrier removes",
    "Archived: cannot sign in; loads, pay and fuel history stay with the carrier"
   ],
   [
    "Connected mailbox and QuickBooks access",
    "Until disconnected or the account closes"
   ],
   [
    "Everything else after an account closes",
    "Copy available for 30 days, then deleted within a further 60 days, except what the law requires us to keep"
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "A driver can ask for their account and personal information to be deleted from inside the Olink Driver app (Account, then Settings, then Delete Account). We tell the carrier and complete the request within 30 days. The carrier may keep load, pay and fuel records it must keep for tax and compliance. Anyone else can ask by writing to support@olinkgo.us.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "11 Your choices and rights"
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "See or correct your information.",
     "b": true
    },
    {
     "t": " Most of it can be seen and changed in the dashboard or the apps. You can also ask us for a copy, or to correct it.",
     "b": false
    }
   ],
   [
    {
     "t": "Delete.",
     "b": true
    },
    {
     "t": " Ask as section 10 explains.",
     "b": false
    }
   ],
   [
    {
     "t": "Get a copy.",
     "b": true
    },
    {
     "t": " Ask us for your information in a common electronic format.",
     "b": false
    }
   ],
   [
    {
     "t": "Disconnect.",
     "b": true
    },
    {
     "t": " Disconnect a mailbox or QuickBooks at any time, in the dashboard or in your Google, Microsoft or Intuit account.",
     "b": false
    }
   ],
   [
    {
     "t": "Location and notifications.",
     "b": true
    },
    {
     "t": " Turn them off in your phone's settings.",
     "b": false
    }
   ],
   [
    {
     "t": "Text messages.",
     "b": true
    },
    {
     "t": " Reply STOP to stop them.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "If you are a driver or other person whose information a carrier put into Olink Dispatch, we may pass your request to that carrier, because it decides about that information. We will not treat you differently for using these rights. We answer requests within 45 days.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "12 How we protect information"
 },
 {
  "k": "ul",
  "items": [
   [
    {
     "t": "All connections to the Service are encrypted (HTTPS and TLS).",
     "b": false
    }
   ],
   [
    {
     "t": "Mailbox access tokens, mailbox passwords, QuickBooks access and ELD keys are encrypted with AES-256-GCM. Our own keys are kept in Google Cloud Secret Manager.",
     "b": false
    }
   ],
   [
    {
     "t": "Documents are kept in private storage and shown through links that expire.",
     "b": false
    }
   ],
   [
    {
     "t": "Each carrier's data is kept separate from every other carrier's, and office users see only what their role allows.",
     "b": false
    }
   ],
   [
    {
     "t": "On the phone, the apps keep your sign-in in the phone's secure storage.",
     "b": false
    }
   ]
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "No system is perfectly secure. If a security incident affects your personal information, we will tell you and the authorities as the law requires.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "13 Cookies and browser storage"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "The web dashboard keeps your sign-in, your name and your light or dark setting in your browser's storage, so you stay signed in. We do not use advertising or analytics cookies.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "14 Children"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Olink Dispatch is for businesses and their staff and drivers. It is not meant for anyone under 18, and we do not knowingly collect information from children.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "15 Changes to this policy"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "If we change this policy, we will post the new version on olinkgo.us with its date. If a change matters, we will also tell carriers by email, and drivers in the Driver app, before it takes effect.",
    "b": false
   }
  ]
 },
 {
  "k": "h2",
  "t": "16 Contact us"
 },
 {
  "k": "p",
  "r": [
   {
    "t": "Questions or requests about privacy: support@olinkgo.us",
    "b": false
   }
  ]
 },
 {
  "k": "p",
  "r": [
   {
    "t": "By post: Olink Technologies LLC, 14823 Cross Valley Rd, Burtonsville, MD 20866",
    "b": false
   }
  ]
 }
]
