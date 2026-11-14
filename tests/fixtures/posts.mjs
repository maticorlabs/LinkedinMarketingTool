// Synthetic LinkedIn posts with the expected classification. Names, companies,
// emails and phone numbers are made up. Add real (anonymised) misclassified posts
// here when tuning the rules.
const P = (name, headline, type = "person") => ({ name, headline, type });

export default [
  // ---------- Employers: direct clients and companies ----------
  { id: "D1", author: P("Priya Shah", "Founder & CEO at BrightApps"),
    text: `Hi LinkedIn! We're looking for a freelance React + Node.js developer to help us finish our MVP over the next 3 months. Remote is fine. Budget is hourly, $40-60/hr depending on experience.
Send your portfolio to hiring@brightapps.io`,
    expect: { label: "employer", confidence: "high", clientType: "Direct client", emails: ["hiring@brightapps.io"], workMode: ["Remote"] } },

  { id: "D2", author: P("Arvind Rao", "CTO at Finlytics"),
    text: `Looking for a contract .NET Core developer (C#, Azure) for a 6-month project. Immediate start.
Interested folks can WhatsApp me at +91 98450 12345 or email cto@finlytics.in`,
    expect: { label: "employer", clientType: "Direct client", emails: ["cto@finlytics.in"], phones: ["+919845012345"], whatsapp: ["+919845012345"], role: "Contract .NET Core developer" } },

  { id: "D3", author: P("DataNest AI", "Software Development · 51-200 employees", "company"),
    text: `We're hiring! 🚀 Contract Python Developer (Django, FastAPI) - 100% remote, 12 months, long term contract.
Apply here: https://careers.datanest.ai/jobs/123`,
    expect: { label: "employer", confidence: "high", clientType: "Company", workMode: ["Remote"] } },

  { id: "D4", author: P("Meera Iyer", "Owner at Luna Candles"),
    text: `Need a Shopify developer to fix a few issues on our store and build a custom product page. Paid project, fixed price. Please DM me if interested.`,
    expect: { label: "employer", confidence: "high", clientType: "Direct client" } },

  { id: "D5", author: P("City Health Partners", "Hospitals and Health Care", "company"),
    text: `RFP: We are inviting proposals from software development companies to build a patient scheduling web application (React front end, .NET backend). Proposals due Nov 30. Contact procurement@cityhealth.org for the RFP document.`,
    expect: { label: "employer", clientType: "Company", emails: ["procurement@cityhealth.org"] } },

  { id: "D6", author: P("Tomas Novak", "VP Product at Veltra Logistics"),
    text: `We're looking for a software development agency to build our customer portal and mobile app (Flutter). Long-term partnership possible. Please share your company profile and past work with me.`,
    expect: { label: "employer", clientType: "Direct client" } },

  { id: "D7", author: P("Sara Kim", "Founder at Helpdeskly"),
    text: `I'm building an AI customer-support product and need a freelance engineer with LangGraph / multi-agent experience to build a RAG pipeline and tool-calling agents. 4-6 weeks, remote, paid hourly. Comment or DM me.`,
    expect: { label: "employer", confidence: "high", clientType: "Direct client" } },

  { id: "D8", author: P("Jonas Weber", "Head of Engineering at StackPilot"),
    text: `Our startup needs a part-time DevOps engineer (AWS, Terraform, Kubernetes) for about 15 hours a week. Remote, contract basis. Email jobs@stackpilot.dev`,
    expect: { label: "employer", confidence: "high", clientType: "Direct client", emails: ["jobs@stackpilot.dev"] } },

  { id: "D9", author: P("Helen Clarke", "Director of IT at Northbank"),
    text: `Seeking an outsourcing partner for a 3-month Java Spring Boot migration project. Team of 3-4 developers needed. Vendors please reach out with rates: vendors@northbank.co.uk or call +44 7400 123456.`,
    expect: { label: "employer", confidence: "high", emails: ["vendors@northbank.co.uk"], phones: ["+447400123456"] } },

  { id: "D10", author: P("Mike Reynolds", "Owner, MR Coaching"),
    text: `Looking for someone to build an iOS + Android app (React Native) for my fitness coaching business. I have designs ready in Figma. Fixed budget. Please send quotes to mike.r.coach@gmail.com`,
    expect: { label: "employer", clientType: "Direct client", emails: ["mike.r.coach@gmail.com"] } },

  { id: "D11", author: P("Karthik N", "Co-founder at Kartly"),
    text: `Hiring: Contract Flutter Developer for 4 months | Remote
We need an experienced Flutter dev to complete our e-commerce app.
Contact: 98765 43210 (Call/WhatsApp)`,
    expect: { label: "employer", confidence: "high", phones: ["+919876543210"], whatsapp: ["+919876543210"] } },

  { id: "D12", author: P("Olivia Grant", "Marketing Director at Bloom Media"),
    text: `Need a WordPress developer for ongoing hourly work (approx 10 hrs/week). Must know WooCommerce and Elementor. Send your rate and portfolio. Paying $25-35/hour.`,
    expect: { label: "employer", confidence: "high", clientType: "Direct client" } },

  { id: "D13", author: P("Kodewerk GmbH", "IT Services", "company"),
    text: `Freelance opportunity: We are looking for a senior Vue.js developer (freelance, remote, 3 months, start ASAP). Rate up to €80/hour. Please send your CV to jobs@kodewerk.de`,
    expect: { label: "employer", confidence: "high", clientType: "Company", emails: ["jobs@kodewerk.de"] } },

  { id: "D14", author: P("Ben Hollis", "Talent Partner at QuantLake"),
    text: `Contract role: Senior Data Engineer (Databricks, Azure, PySpark). 6 months, outside IR35, hybrid in London 1 day a week. £550/day. Interested candidates send CV to talent@quantlake.co.uk`,
    expect: { label: "employer", clientType: "Recruiter / staffing", emails: ["talent@quantlake.co.uk"] } },

  { id: "D15", author: P("Lucia Ferreira", "Head of RevOps at Zentro"),
    text: `We need a Salesforce developer (Apex, LWC) on a freelance basis to help with a Sales Cloud implementation. 2-3 months, remote. DM me with your availability.`,
    expect: { label: "employer", confidence: "high", clientType: "Direct client" } },

  { id: "D16", author: P("Raj Malhotra", "Operations Manager at GreenLeaf Software"),
    text: `Looking for help with a legacy PHP / Laravel application - we need someone to maintain it and add a few features. Part-time contract, remote. Reach me at ops@greenleafsoft.com`,
    expect: { label: "employer", emails: ["ops@greenleafsoft.com"] } },

  { id: "D17", author: P("Anna Brooks", "Technical Recruiter at TalentBridge"),
    text: `Our client is looking for a QA Automation Engineer (Playwright, TypeScript) for a 6 month contract, remote (EST hours). Please share your resume at anna@talentbridge.us`,
    expect: { label: "employer", confidence: "high", clientType: "Recruiter / staffing", emails: ["anna@talentbridge.us"] } },

  { id: "D18", author: P("Sneha Reddy", "HR at Vyom Tech"),
    text: `Urgent requirement for a GenAI developer (RAG, LangChain, Python) on contract for 3 months. Location: Hyderabad / Remote. Share profiles to hr@vyomtech.in or call +91-40-4012-3456`,
    expect: { label: "employer", clientType: "Recruiter / staffing", emails: ["hr@vyomtech.in"], phones: ["+914040123456"], role: "GenAI developer" } },

  { id: "D19", author: P("MapleCloud", "IT Services and IT Consulting", "company"),
    text: `We are hiring a ServiceNow developer on a 12-month contract (Toronto, hybrid). C2C or T4. Apply: https://jobs.lever.co/maplecloud/abc`,
    expect: { label: "employer", confidence: "high", clientType: "Company", workMode: ["Hybrid"] } },

  { id: "D20", author: P("Rahul Kapoor", "IT Recruiter at CloudVista"),
    text: `𝐋𝐨𝐨𝐤𝐢𝐧𝐠 𝐟𝐨𝐫 𝐚 𝐂𝐨𝐧𝐭𝐫𝐚𝐜𝐭 .𝐍𝐄𝐓 𝐃𝐞𝐯𝐞𝐥𝐨𝐩𝐞𝐫
𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧: 6 months
𝐋𝐨𝐜𝐚𝐭𝐢𝐨𝐧: Remote (US hours)
Send resumes to rahul.k@cloudvista.com`,
    expect: { label: "employer", confidence: "high", clientType: "Recruiter / staffing", emails: ["rahul.k@cloudvista.com"], duration: "6 months" } },

  // ---------- Employers: recruiters and staffing firms ----------
  { id: "R1", author: P("Chris Doyle", "Sr. Technical Recruiter at Apex Staffing"),
    text: `Role: Java Full Stack Developer
Location: Dallas, TX (Hybrid)
Duration: 12+ Months
Visa: USC/GC/H1B
C2C is fine. Please send resumes to jobs@apexstaffing.com
#c2c #hiring #java`,
    expect: { label: "employer", confidence: "high", clientType: "Recruiter / staffing", emails: ["jobs@apexstaffing.com"], limits: [], role: "Java Full Stack Developer" } },

  { id: "R2", author: P("Maria Lopez", "Account Manager at NexGen IT"),
    text: `W2 contract only - no C2C.
Position: Senior Angular Developer
Duration: 6 months, extendable
Location: Remote (CST)
Email: maria.lopez@nexgenit.com | Phone: (469) 555-0143`,
    expect: { label: "employer", clientType: "Recruiter / staffing", phones: ["+14695550143"], limits: ["No C2C (W2 only)"] } },

  { id: "R3", author: P("Pooja Desai", "Talent Acquisition at SkillBridge"),
    text: `Urgent Requirement | .NET Developer | Contract (6 Months) | Pune
Exp: 5+ years
Skills: C#, ASP.NET Core, SQL Server, Azure
Immediate joiners preferred. Share CV at careers@skillbridge.co.in / 9823012345`,
    expect: { label: "employer", clientType: "Recruiter / staffing", emails: ["careers@skillbridge.co.in"], phones: ["+919823012345"], role: ".NET Developer" } },

  { id: "R4", author: P("Dan Fisher", "Recruiter"),
    text: `My client, a fintech in New York, is looking for a Senior React Native developer on a contract-to-hire basis. Remote within US. Rate: $70-80/hr on W2. DM me for details.`,
    expect: { label: "employer", clientType: "Recruiter / staffing" } },

  { id: "R5", author: P("Sam Patel", "Delivery Manager at PrimeTalent"),
    text: `C2C Requirement: Python Developer with AWS Lambda
Remote | 12 months
Please reach me at +1 (201) 555-0123 or sam@primetalent.us`,
    expect: { label: "employer", emails: ["sam@primetalent.us"], phones: ["+12015550123"] } },

  { id: "R6", author: P("Jennifer Moss", "Recruiter at Peach Staffing"),
    text: `Hiring for a Sr. ServiceNow Developer - W2 contract, 9 months. USC/GC only, no sponsorship. Hybrid in Atlanta. Send your resume to jen@peachstaffing.com`,
    expect: { label: "employer", clientType: "Recruiter / staffing", limits: ["US citizens / GC only", "No visa sponsorship"] } },

  { id: "R7", author: P("Priya Menon", "Senior Recruiter at TalentSphere"),
    text: `Looking for strong profiles for Data Engineer (Snowflake + dbt) - Contract - Remote. Kindly share your updated resume to priya@talentsphere.in`,
    expect: { label: "employer", clientType: "Recruiter / staffing", emails: ["priya@talentsphere.in"] } },

  { id: "R8", author: P("Vikram Singh", "Talent Acquisition Specialist"),
    text: `We are hiring for one of our clients: SAP ABAP Consultant | Contract 6 months | Remote (India). Interested candidates can share CV on hr@corpstaff.in`,
    expect: { label: "employer", clientType: "Recruiter / staffing", emails: ["hr@corpstaff.in"] } },

  { id: "R9", author: P("Nadia Haddad", "Talent Lead at DevLance"),
    text: `🚨 Freelance opportunities! We are looking for freelance developers for multiple client projects: Next.js, Node.js, Python/Django. Fully remote, paid hourly. Apply via https://forms.gle/AbC123xyz`,
    expect: { label: "employer", linkKinds: ["form"] } },

  { id: "R10", author: P("Greg Hall", "Recruiting Manager at TalentLogic"),
    text: `Job Title: Golang Engineer (Contract)
Client: Fortune 500 retailer
Location: Remote, US
Pay Rate: $75/hr W2 or $85/hr C2C
Email resumes: golang@talentlogic.com`,
    expect: { label: "employer", confidence: "high", emails: ["golang@talentlogic.com"], role: "Golang Engineer (Contract)", endClient: "Fortune 500 retailer" } },

  { id: "R11", author: P("Ritu Sharma", "Recruitment Lead"),
    text: `Hiring Contract Java Developers (Spring Boot, Microservices) - 6 months - Bangalore/Remote. WhatsApp your CV to +91 99000 11223.`,
    expect: { label: "employer", phones: ["+919900011223"], whatsapp: ["+919900011223"] } },

  { id: "R12", author: P("Omar Khalid", "Project Director at DesertSoft"),
    text: `We are looking for a freelance Odoo developer in Dubai for a 2-month project. Please contact +971 50 123 4567 or projects@desertsoft.ae`,
    expect: { label: "employer", emails: ["projects@desertsoft.ae"], phones: ["+971501234567"] } },

  // ---------- Job seekers ----------
  { id: "S1", author: P("Arjun Mehta", "Senior .NET Developer | Open to work"),
    text: `#OpenToWork I'm a Senior .NET Developer with 8 years of experience in C#, Azure and microservices. Open to contract and full-time roles. Email me at dev.arjun@gmail.com`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S2", author: P("Lena Park", "React / TypeScript Developer"),
    text: `Hi everyone, I'm looking for remote contract roles as a React/TypeScript developer. 6+ years experience. Any leads appreciated! 🙏`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S3", author: P("Tom Becker", "Python Engineer"),
    text: `After 5 great years at Contoso I was impacted by the recent layoffs. I'm a Python and Django engineer looking for my next opportunity - freelance or full time. Referrals appreciated!`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S4", author: P("Ali Raza", "Flutter Developer"),
    text: `Seeking freelance projects in Flutter and Firebase. I have built 20+ apps for clients worldwide. DM me for your next project!`,
    expect: { label: "rejected", reason: ["seeker", "seller"] } },

  { id: "S5", author: P("Kevin Ortiz", "Java Developer"),
    text: `Hiring managers and recruiters: I'm available immediately for contract Java / Spring Boot roles. Happy to share my resume.`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S6", author: P("Rohit Verma", "Full Stack Developer"),
    text: `Name: Rohit Verma
Total Experience: 4 years
Skills: Angular, Node.js, MongoDB
Notice Period: Immediate
Current Location: Noida
Looking for contract or full time opportunities.`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S7", author: P("Arjun Dev", "MERN Developer"),
    text: `Available for hire! Full stack developer (MERN) open for freelance projects. Check out my portfolio: https://arjun.dev`,
    expect: { label: "rejected", reason: ["seeker", "seller"] } },

  { id: "S8", author: P("Nina Petrova", "QA Automation Engineer"),
    text: `QA automation engineer (Selenium, Cypress) looking for remote work. Contract or part-time is fine.`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S9", author: P("Marcus Lee", "Senior DevOps Engineer"),
    text: `Senior DevOps engineer here (AWS, Kubernetes, Terraform). Looking for a contract. Can start next week.`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S10", author: P("Ankit Jain", "Software Engineer"),
    text: `Looking for referrals for SDE / Software Engineer roles at product companies. 3 years of experience in Java and React.`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S11", author: P("Hassan Ali", "Freelance AI Engineer"),
    text: `I am a freelance AI engineer specialising in RAG and LangChain chatbots. If you need an AI agent for your business, message me.`,
    expect: { label: "rejected", reason: ["seller", "seeker"] } },

  { id: "S12", author: P("Divya Nair", "Salesforce Developer"),
    text: `Excited to share that I'm open to new opportunities as a Salesforce developer (Apex, LWC). Contract roles preferred. My CV: https://drive.google.com/x`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S13", author: P("Aman Gupta", "CS Student"),
    text: `Final year CS student looking for an internship or part-time developer job in web development (React, Node). Please help me find one!`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "S14", author: P("Eva Lindqvist", "Data Engineer"),
    text: `Experienced Data Engineer seeking contract opportunities (Databricks, Spark, Airflow). Available from December.`,
    expect: { label: "rejected", reason: "seeker" } },

  // ---------- Freelancers and agencies selling services ----------
  { id: "A1", author: P("WebNest Studio", "Web design agency", "company"),
    text: `Are you looking for a reliable web developer for your business? We build fast, SEO-friendly websites in WordPress and React. Contact us today for a free quote!`,
    expect: { label: "rejected", reason: "seller" } },

  { id: "A2", author: P("CodeCraft Labs", "Software Development", "company"),
    text: `We offer custom software development services: web apps, mobile apps, AI chatbots and cloud solutions. Hire dedicated developers on hourly or fixed price contracts. www.codecraftlabs.com`,
    expect: { label: "rejected", reason: "seller" } },

  { id: "A3", author: P("AppForge", "Mobile app agency", "company"),
    text: `Need a mobile app for your startup? We can help you build it in 8 weeks with Flutter. DM us to get started.`,
    expect: { label: "rejected", reason: "seller" } },

  { id: "A4", author: P("Bilal Ahmed", "Shopify Expert"),
    text: `I will build your Shopify store or fix any Shopify issue. 5 years of experience, 200+ happy clients. Check out my Fiverr gig, link in comments.`,
    expect: { label: "rejected", reason: "seller" } },

  { id: "A5", author: P("Ravi Kumar", "BDM at Offshore Dev Co"),
    text: `Do you need a dedicated .NET team for your next project? Our offshore developers are available on a contract basis starting this month. Let's talk!`,
    expect: { label: "rejected", reason: "seller" } },

  { id: "A6", author: P("Pedro Alves", "Full Stack Developer"),
    text: `Looking for a developer? I'm a full stack developer (Laravel + Vue) available for freelance work. Hire me on Upwork!`,
    expect: { label: "rejected", reason: ["seller", "seeker"] } },

  { id: "A7", author: P("Nimbus Tech", "Software Development", "company"),
    text: `Our team has delivered 150+ projects in React, Node.js and AWS. If you're planning to build a SaaS product, we can help. Book a free consultation.`,
    expect: { label: "rejected", reason: ["seller", "no_hiring_intent"] } },

  { id: "A8", author: P("Leo Martins", "Founder at PyStudio"),
    text: `We are a small Python/Django development studio looking for new clients. We build web apps, APIs and data dashboards. Send me a message!`,
    expect: { label: "rejected", reason: "seller" } },

  { id: "A9", author: P("LearnHub", "E-learning", "company"),
    text: `Enroll now in our Full Stack Java Developer course! New batch starts Monday. Placement assistance and live projects included. Limited seats - register at https://learnhub.in`,
    expect: { label: "rejected", reason: "training" } },

  { id: "A10", author: P("AI Builders Club", "Community", "company"),
    text: `Join our free webinar on building AI agents with LangChain this Saturday. Register here: https://lu.ma/agents101`,
    expect: { label: "rejected", reason: "training" } },

  // ---------- Bench / hotlists ----------
  { id: "H1", author: P("IT Bench Inc", "Staffing", "company"),
    text: `Hotlist: Available consultants for C2C
1. Java Developer - 10 yrs - H1B - Open to relocate
2. .NET Developer - 8 yrs - GC
Please share your C2C requirements to bench@itbench.com`,
    expect: { label: "rejected", reason: "hotlist" } },

  { id: "H2", author: P("Suresh Babu", "Bench Sales Recruiter"),
    text: `I have a Sr. Python developer available on my bench for C2C roles. Please reach out with requirements.`,
    expect: { label: "rejected", reason: "hotlist" } },

  { id: "H3", author: P("Mahesh R", "US IT Bench Sales"),
    text: `Bench Sales Recruiter here. Looking for C2C requirements for my consultants: Data Engineer, DevOps, Java. Email: sales@benchpro.us`,
    expect: { label: "rejected", reason: "hotlist" } },

  { id: "H4", author: P("Kiran Rao", "Business Development Manager"),
    text: `Our consultants are available for new C2C projects - Salesforce, ServiceNow and Workday. Kindly forward your requirements.`,
    expect: { label: "rejected", reason: "hotlist" } },

  // ---------- Not software ----------
  { id: "N1", author: P("Bright Co", "Retail", "company"),
    text: `We're hiring a contract accountant for 3 months to help with year-end close. Remote OK. Email finance@brightco.com`,
    expect: { label: "rejected", reason: "not_software" } },

  { id: "N2", author: P("Sunil Patil", "Project Manager"),
    text: `Looking for a freelance civil engineer for a residential construction project in Pune. Contract basis. Call 9822012345.`,
    expect: { label: "rejected", reason: "not_software" } },

  { id: "N3", author: P("Skyline Realty", "Real Estate", "company"),
    text: `Leading real estate developer looking for a contract sales manager for our new township project in Gurgaon.`,
    expect: { label: "rejected", reason: "not_software" } },

  { id: "N4", author: P("Grace Liu", "Content Lead"),
    text: `Need a freelance content writer for our blog - 8 articles a month, paid per article. DM me.`,
    expect: { label: "rejected", reason: "not_software" } },

  { id: "N5", author: P("Hana Sato", "Marketing Manager"),
    text: `We're looking for a freelance graphic designer to create social media posts and a logo. Budget $300.`,
    expect: { label: "rejected", reason: "not_software" } },

  // ---------- Full-time only ----------
  { id: "F1", author: P("Acme Robotics", "Robotics", "company"),
    text: `We're hiring a Senior Backend Engineer (Go, Kubernetes) - full-time, permanent, hybrid in Berlin. Competitive salary and equity. Apply: https://jobs.ashbyhq.com/acme/123`,
    expect: { label: "rejected", reason: "fulltime" } },

  { id: "F2", author: P("Lakshmi P", "HR at TechMahan"),
    text: `Immediate joiners! Hiring Java developers with 3-6 years experience for our Chennai office. CTC up to 18 LPA. Share resume at hr@techmahan.in`,
    expect: { label: "rejected", reason: ["fulltime", "no_contract_signal"] } },

  { id: "F3", author: P("Remotely Inc", "Software", "company"),
    text: `Join our team as a Full-time React Developer! Remote-first company, great benefits, 401k. Apply now.`,
    expect: { label: "rejected" } },

  { id: "F4", author: P("FinSys", "Financial Services", "company"),
    text: `We are hiring a Permanent SAP FICO Consultant for our Mumbai office. 8+ years. Send CV to jobs@finsys.co.in`,
    expect: { label: "rejected", reason: "fulltime" } },

  // ---------- No hiring intent ----------
  { id: "X1", author: P("Chloe Martin", "Freelance Developer"),
    text: `Freelancing as a developer taught me 3 things: price your work properly, write clear contracts, and never skip discovery calls. What would you add?`,
    expect: { label: "rejected" } },

  { id: "X2", author: P("DevTrends", "Research", "company"),
    text: `AI agents are changing how companies hire contract developers. Our latest report looks at 500 teams using LangChain and CrewAI in production.`,
    expect: { label: "rejected", reason: "no_hiring_intent" } },

  { id: "X3", author: P("Orbit Apps", "Software", "company"),
    text: `Congratulations to our engineering team for shipping the new React Native app! Proud of what this team has built.`,
    expect: { label: "rejected" } },

  { id: "X4", author: P("Platform Co", "Software", "company"),
    text: `Thrilled to welcome three new contract developers to our platform team this month!`,
    expect: { label: "rejected" } },

  // ---------- Tricky wording ----------
  { id: "T1", author: P("Ethan Wu", "Founder at ChainVault"),
    text: `Freelance Solidity developer needed to audit and extend our smart contracts (ERC-20, staking). 2-week project, paid in USD. DM me.`,
    expect: { label: "employer", confidence: "high" } },

  { id: "T2", author: P("Max Turner", "Founder"),
    text: `Looking for a technical co-founder (full stack, AI) to build our SaaS. Equity only at this stage.`,
    expect: { label: "rejected", reason: ["unpaid", "cofounder"] } },

  { id: "T3", author: P("Dr. Anita Rao", "Owner, SmileCare Dental Clinic"),
    text: `Looking for recommendations for a good Flutter freelancer - we need someone to build a simple booking app for our clinic. Any suggestions?`,
    expect: { label: "employer", clientType: "Direct client" } },

  { id: "T4", author: P("MediSoft UK", "Software Development", "company"),
    text: `We provide healthcare software to clinics across the UK and are looking for a contract React developer to join our team for 6 months. Remote. Apply via the link below.`,
    expect: { label: "employer" } },

  { id: "T5", author: P("InfoWave", "IT Services", "company"),
    text: `We're hiring! Open roles: Senior Java Engineer (full-time) and two contract Angular developers (6 months). Remote within India. Send resumes to jobs@infowave.in`,
    expect: { label: "employer", emails: ["jobs@infowave.in"] } },

  { id: "T6", author: P("TopDevs", "Staffing", "company"), promoted: true,
    text: `Hire top 3% freelance developers in 48 hours. Start your risk-free trial today!`,
    expect: { label: "rejected", reason: "promoted" } },

  { id: "T7", author: P("Neha Kulkarni", "Engineering Manager at PayNest"),
    text: `Contract Python developer needed (6 months). Budget 120000-150000 INR per month. Job ID 744000161227765. Reach out at +91 98200 98200.`,
    expect: { label: "employer", phones: ["+919820098200"], role: "Contract Python developer" } },

  { id: "T8", author: P("John Carter", "CTO at PixelForge"),
    text: `Looking for a freelance Angular developer for a 2 month project. Email: john [at] pixelforge [dot] io`,
    expect: { label: "employer", emails: ["john@pixelforge.io"] } },

  { id: "T9", author: P("Ivan Petrov", "Java Backend Developer"),
    text: `#hiring #opentowork #java Hello recruiters! Java backend developer with 6 years experience, available for C2C contracts.`,
    expect: { label: "rejected", reason: "seeker" } },

  { id: "T10", author: P("Weblynx", "Web Development", "company"),
    text: `Contract opportunity: we need a Laravel developer available to start immediately for a 3-month remote project. Hourly rate negotiable. Email cv@weblynx.co`,
    expect: { label: "employer", emails: ["cv@weblynx.co"] } },

  { id: "T11", author: P("Lena Novak", "Creative Director at StudioMint"),
    text: `I'm hiring a freelance UI/UX designer and a React developer for a 6-week project. Remote. Send portfolios to me directly: lena@studiomint.co`,
    expect: { label: "employer", emails: ["lena@studiomint.co"] } },

  { id: "T12", author: P("Cloudline", "IT Services", "company"),
    links: [{ href: "https://lnkd.in/gX12abC", text: "lnkd.in/gX12abC" }],
    text: `We are looking for a freelance Azure DevOps engineer for a 3 month engagement. Details and apply link: lnkd.in/gX12abC`,
    expect: { label: "employer", linkKinds: ["shortlink"] } },

  { id: "T13", author: P("Sophie Laurent", "Product Manager at Lumio"),
    text: `We need 2 senior Node.js developers for a 4-month contract to help us rebuild our payments API. Remote (EU time zones). Please email sophie@lumio.eu with your CV and daily rate.`,
    expect: { label: "employer", confidence: "high", clientType: "Direct client", emails: ["sophie@lumio.eu"] } },

  { id: "T14", author: P("Daniel Cho", "Freelance iOS Developer"),
    text: `Looking for new projects! I build native iOS apps in Swift and SwiftUI. 10 apps shipped. DM me if you need an iPhone app.`,
    expect: { label: "rejected", reason: ["seller", "seeker"] } },

  { id: "T15", author: P("Fatima Noor", "Recruiter at HireHub"),
    text: `Looking for a freelance Power BI developer to build 5 dashboards from our SQL data. Remote, about 40 hours total. Interested? Email fatima@hirehub.pk or WhatsApp +92 300 1234567`,
    expect: { label: "employer", emails: ["fatima@hirehub.pk"], phones: ["+923001234567"], whatsapp: ["+923001234567"] } }
];
