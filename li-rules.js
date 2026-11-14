/* Freelance Lead Finder: LinkedIn rules.
   Builds the LinkedIn post searches, decides whether a post comes from someone who
   is hiring (an employer) or from someone looking for work, and pulls out the
   requirement and contact details. Pure functions only (no DOM, no chrome.*), so the
   same file runs in the background worker, the dashboard and the Node tests.
   Phone parsing uses libphonenumber-js (vendor/libphonenumber-min.js), which must be
   loaded first in the browser; Node tests load it automatically. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FLFRules = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  function phoneLib() {
    if (root.libphonenumber) return root.libphonenumber;
    if (typeof require === "function") {
      try { return require("./vendor/libphonenumber-min.js"); } catch (e) { /* not available */ }
    }
    return null;
  }

  // ---------- Options ----------
  const LI_DEFAULTS = {
    datePosted: "past-24h",
    includeRecruiters: true,
    skipFullTimeOnly: true,
    remoteOnly: false,
    disabledQueries: [],
    customQueries: []
  };
  const liOptions = (o) => Object.assign({}, LI_DEFAULTS, o || {});

  // ---------- Search queries ----------
  const ENG = '(contract OR freelance OR contractor OR C2C OR "part time")';
  const QUERIES = [
    { id: "i-looking", group: "Intent", label: "Looking for a freelance or contract developer", q: '"looking for" (freelance OR freelancer OR contract OR contractor) (developer OR engineer OR programmer)' },
    { id: "i-need-dev", group: "Intent", label: "Need a developer / developers needed", q: '"need a developer" OR "need developers" OR "developer needed" OR "developers needed" OR "need a programmer"' },
    { id: "i-agency", group: "Intent", label: "Looking for a software company, agency or tech partner", q: '("looking for" OR need OR seeking OR recommend) ("software development company" OR "development agency" OR "dev agency" OR "outsourcing partner" OR "development partner" OR "tech partner")' },
    { id: "i-rfp", group: "Intent", label: "RFP / RFQ for software work", q: '(RFP OR RFQ OR "request for proposal" OR tender) ("software development" OR "app development" OR "web development" OR "mobile app")' },
    { id: "i-c2c", group: "Intent", label: "C2C / corp-to-corp requirements", q: '(C2C OR "corp to corp") (requirement OR "job opening" OR position OR role) (developer OR engineer)' },
    { id: "i-contract-role", group: "Intent", label: "Contract roles and contract-to-hire", q: '("contract role" OR "contract position" OR "contract opportunity" OR "contract to hire") (developer OR engineer)' },
    { id: "i-freelance-project", group: "Intent", label: "Freelance, fixed-price and hourly projects", q: '("freelance project" OR "freelance opportunity" OR "project based" OR "fixed price" OR "hourly contract") (developer OR development)' },
    { id: "i-build-app", group: "Intent", label: "Someone wants an app or MVP built", q: '("build an app" OR "build our app" OR "build an MVP" OR "build our MVP" OR "build a platform") ("looking for" OR need OR hiring)' },
    { id: "s-python", group: "Stack", label: "Python / Django / FastAPI", q: `("python developer" OR "django developer" OR fastapi OR "python engineer") ${ENG}` },
    { id: "s-dotnet", group: "Stack", label: ".NET / C#", q: `(".NET developer" OR "dotnet developer" OR "C# developer" OR "ASP.NET" OR Blazor) ${ENG}` },
    { id: "s-java", group: "Stack", label: "Java / Spring Boot", q: `("java developer" OR "spring boot" OR "java engineer") ${ENG}` },
    { id: "s-frontend", group: "Stack", label: "React / Angular / Vue / frontend", q: `("react developer" OR "angular developer" OR "vue developer" OR "next.js" OR "frontend developer") ${ENG}` },
    { id: "s-fullstack", group: "Stack", label: "Node.js / full stack / MERN", q: `("node.js developer" OR "nodejs developer" OR "full stack developer" OR "MERN stack") ${ENG}` },
    { id: "s-php-cms", group: "Stack", label: "PHP / Laravel / WordPress / Shopify", q: `("php developer" OR "laravel developer" OR "wordpress developer" OR "shopify developer") ${ENG}` },
    { id: "s-mobile", group: "Stack", label: "Mobile: Flutter, React Native, iOS, Android", q: `("flutter developer" OR "react native developer" OR "ios developer" OR "android developer" OR "mobile app developer") ${ENG}` },
    { id: "s-ai", group: "Stack", label: "AI / LLM / GenAI / ML", q: `("AI developer" OR "AI engineer" OR "generative AI" OR LLM OR "machine learning engineer") ${ENG}` },
    { id: "s-agents", group: "Stack", label: "RAG / multi-agent / AI agents", q: `(RAG OR "multi-agent" OR "AI agent" OR agentic OR LangChain OR LangGraph OR CrewAI OR AutoGen) ${ENG}` },
    { id: "s-devops", group: "Stack", label: "DevOps / cloud", q: `("devops engineer" OR "cloud engineer" OR AWS OR Azure OR kubernetes OR terraform) ${ENG}` },
    { id: "s-data", group: "Stack", label: "Data engineering / BI", q: `("data engineer" OR databricks OR snowflake OR "power bi" OR "ETL developer") ${ENG}` },
    { id: "s-enterprise", group: "Stack", label: "Salesforce / ServiceNow / SAP / Dynamics", q: `("salesforce developer" OR servicenow OR "SAP consultant" OR "dynamics 365" OR "power platform") ${ENG}` },
    { id: "s-qa", group: "Stack", label: "QA automation / testing", q: `("QA automation" OR "test automation" OR selenium OR playwright OR SDET) ${ENG}` },
    { id: "s-other", group: "Stack", label: "Go / Rust / Ruby / C++ / Scala", q: `(golang OR "rust developer" OR "ruby on rails" OR "c++ developer" OR "scala developer") ${ENG}` },
    { id: "s-general", group: "Stack", label: "General software / backend / web", q: `("software developer" OR "software engineer" OR "backend developer" OR "web developer") ${ENG}` }
  ];

  function searchUrl(q, datePosted) {
    let u = "https://www.linkedin.com/search/results/content/?keywords=" + encodeURIComponent(q);
    if (datePosted) u += "&datePosted=" + encodeURIComponent(`"${datePosted}"`);
    return u + "&sortBy=" + encodeURIComponent('"date_posted"') + "&origin=FACETED_SEARCH";
  }

  function buildQueries(opts) {
    const o = liOptions(opts);
    const off = new Set(o.disabledQueries || []);
    const list = QUERIES.filter((q) => !off.has(q.id)).map((q) => Object.assign({}, q));
    for (const raw of o.customQueries || []) {
      const q = String(raw || "").trim();
      if (q) list.push({ id: "c-" + hash32(q, 0x811c9dc5), group: "Custom", label: q.length > 70 ? q.slice(0, 67) + "…" : q, q });
    }
    return list.map((q) => Object.assign(q, { url: searchUrl(q.q, o.datePosted) }));
  }

  // ---------- Text helpers ----------
  function normalizeText(s) {
    return String(s || "")
      .normalize("NFKC") // turns LinkedIn's "bold" unicode letters (𝐋𝐨𝐨𝐤𝐢𝐧𝐠) into plain text
      .replace(/[​-‍⁠﻿]/g, "")
      .replace(/ /g, " ")
      .replace(/[‘’ʼ′]/g, "'")
      .replace(/[“”″]/g, '"')
      .replace(/[‐-―−]/g, "-")
      .replace(/\r/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'\])]+|\b(?:lnkd\.in|bit\.ly|forms\.gle|wa\.me|t\.co|calendly\.com|tinyurl\.com)\/[^\s<>"'\])]*/gi;
  const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi;
  const blank = (m) => " ".repeat(m.length);
  // Lower-case text with links and emails blanked out (same length, so indexes line up).
  // Abbreviation dots ("Sr.", "e.g.") are blanked so they don't end a sentence.
  const analysisText = (lower) => lower.replace(URL_RE, blank).replace(EMAIL_RE, blank)
    .replace(/\b(?:sr|jr|mr|mrs|ms|dr|approx|inc|ltd|corp|vs|etc|st|no)\./g, (m) => m.slice(0, -1) + " ")
    .replace(/\b(?:e\.g|i\.e)\./g, (m) => m.replace(/\./g, " "));

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function phraseSource(p) {
    const esc = escapeRe(p.toLowerCase()).replace(/\s+/g, "[\\s-]+");
    const pre = /^[a-z0-9]/i.test(p) ? "\\b" : p[0] === "/" ? "" : "(?<![a-z0-9])";
    const post = /[a-z0-9]$/i.test(p) ? "\\b" : "(?![a-z0-9])";
    return pre + esc + post;
  }
  const phraseRe = (list, flags) => new RegExp(list.map(phraseSource).join("|"), flags || "i");

  function hash32(str, seed) {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16).padStart(8, "0");
  }

  function tidy(s, max) {
    let t = String(s || "").replace(/^[^a-z0-9(.#+]+/i, "").replace(/\s+/g, " ").replace(/[\s|,;:\-]+$/, "").trim();
    if (max && t.length > max) t = t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
    return t;
  }

  // ---------- Tech stacks ----------
  const TECH = [
    ["Python", ["python", "django", "flask", "fastapi", "pandas", "pyspark"]],
    [".NET / C#", [".net", "dotnet", "c#", "asp.net", ".net core", "blazor", "vb.net", "entity framework", "wpf", ".net maui"]],
    ["Java", ["java", "spring boot", "springboot", "spring framework", "j2ee", "hibernate"]],
    ["JavaScript / TypeScript", ["javascript", "typescript", "es6"]],
    ["React", ["react", "reactjs", "react.js", "next.js", "nextjs", "redux"]],
    ["Angular", ["angular", "angularjs"]],
    ["Vue", ["vue", "vue.js", "vuejs", "nuxt"]],
    ["Node.js", ["node.js", "nodejs", "node js", "express.js", "expressjs", "nestjs", "nest.js"]],
    ["Full stack", ["full stack", "fullstack", "mern", "mean stack", "mevn"]],
    ["Frontend", ["frontend", "front end", "ui developer", "html", "css", "tailwind"]],
    ["Backend / API", ["backend", "back end", "api development", "rest api", "rest apis", "graphql", "microservices"]],
    ["PHP", ["php", "laravel", "symfony", "codeigniter"]],
    ["WordPress / Shopify / CMS", ["wordpress", "woocommerce", "shopify", "magento", "drupal", "webflow", "wix"]],
    ["Ruby", ["ruby on rails", "ruby", "rails developer"]],
    ["Go", ["golang", "go developer", "go engineer"]],
    ["Rust", ["rust developer", "rust engineer", "rustlang"]],
    ["C / C++", ["c++", "embedded c", "c/c++"]],
    ["Mobile", ["flutter", "dart", "react native", "ios", "swiftui", "swift developer", "objective-c", "android", "kotlin", "mobile app", "mobile apps", "mobile developer", "app developer", "ionic", "xamarin"]],
    ["AI / ML", ["ai", "artificial intelligence", "machine learning", "ml engineer", "deep learning", "llm", "llms", "genai", "gen ai", "generative ai", "gpt", "openai", "chatgpt", "claude ai", "anthropic", "gemini", "nlp", "computer vision", "pytorch", "tensorflow", "hugging face", "huggingface", "fine-tuning", "fine tuning", "mlops", "data scientist", "data science", "prompt engineer", "prompt engineering", "chatbot", "chatbots", "voice agent", "conversational ai"]],
    ["RAG / AI agents", ["rag", "retrieval augmented", "vector database", "vector db", "pinecone", "weaviate", "langchain", "langgraph", "llamaindex", "llama index", "crewai", "crew ai", "autogen", "multi-agent", "multi agent", "multiagent", "ai agent", "ai agents", "agentic", "mcp", "model context protocol", "semantic kernel", "n8n"]],
    ["Cloud / DevOps", ["aws", "azure", "gcp", "google cloud", "devops", "kubernetes", "k8s", "docker", "terraform", "ansible", "jenkins", "ci/cd", "cicd", "sre", "site reliability", "cloud engineer", "cloud architect", "serverless", "aws lambda", "openshift"]],
    ["Data", ["data engineer", "data engineering", "databricks", "snowflake", "spark", "airflow", "etl", "dbt", "power bi", "powerbi", "tableau", "looker", "data warehouse", "bigquery", "redshift", "kafka", "data analyst", "data pipeline", "data pipelines"]],
    ["Databases", ["sql", "postgres", "postgresql", "mysql", "mongodb", "pl/sql", "plsql", "sql server", "redis", "dynamodb", "oracle database"]],
    ["Salesforce", ["salesforce", "sfdc", "apex", "lwc", "mulesoft"]],
    ["ServiceNow", ["servicenow"]],
    ["SAP", ["sap", "abap", "s/4hana", "s4hana", "sap fico", "sap btp"]],
    ["Microsoft Dynamics / Power Platform", ["dynamics 365", "d365", "dynamics crm", "power apps", "powerapps", "power automate", "power platform", "sharepoint", "copilot studio"]],
    ["Other enterprise", ["oracle", "workday", "guidewire", "pega", "appian", "outsystems", "netsuite", "odoo", "zoho"]],
    ["QA / Testing", ["qa", "quality assurance", "test automation", "automation testing", "automation tester", "manual testing", "selenium", "playwright", "cypress", "appium", "sdet", "tester", "testers", "performance testing", "jmeter"]],
    ["Blockchain / Web3", ["blockchain", "solidity", "web3", "smart contract", "smart contracts", "defi", "ethereum", "solana"]],
    ["Game / AR / VR", ["unity3d", "unity developer", "unreal engine", "game developer", "game development", "ar/vr", "augmented reality", "virtual reality"]],
    ["Embedded / IoT", ["embedded systems", "embedded software", "embedded engineer", "embedded developer", "firmware", "iot", "rtos", "fpga"]],
    ["Security", ["cybersecurity", "cyber security", "penetration testing", "pentest", "devsecops", "appsec"]],
    ["UI / UX", ["ui/ux", "ux designer", "ui designer", "figma", "product designer"]],
    ["Software (general)", ["software developer", "software developers", "software engineer", "software engineers", "software development", "software engineering", "web developer", "web developers", "web development", "web app", "web application", "web applications", "app development", "application development", "programmer", "programmers", "coder", "developer", "developers", "dev", "devs", "saas", "mvp", "custom software", "software company", "software agency", "dev team", "development team", "tech team", "tech partner", "technical partner", "it consultant", "it contractor", "it services", "website", "web site", "web portal", "mobile application", "software"]]
  ];
  const TECH_RES = TECH.map(([tag, terms]) => [tag, phraseRe(terms)]);
  const NON_SOFTWARE_DEV = /\b(?:real estate|property|land|residential|commercial|construction|housing|township|business|curriculum|course|content|talent|leadership|community)[\s-]+develop(?:er|ers|ment)\b/g;

  function techTags(a) {
    const t = a.replace(NON_SOFTWARE_DEV, blank);
    const tags = TECH_RES.filter(([, re]) => re.test(t)).map(([tag]) => tag);
    return tags.length > 1 ? tags.filter((x) => x !== "Software (general)") : tags;
  }

  // ---------- Engagement (contract / freelance / outsourcing) ----------
  const ENGAGEMENT = [
    ["Contract", ["contract", "contracts", "contractor", "contractors", "contractual", "contract basis", "on contract"], true],
    ["Freelance", ["freelance", "freelancer", "freelancers", "freelancing"], true],
    ["C2C", ["c2c", "corp to corp", "corp2corp"], true],
    ["W2", ["w2", "w-2"], false],
    ["1099", ["1099"], true],
    ["Part-time", ["part time", "parttime"], true],
    ["Hourly", ["hourly", "per hour", "/hr", "/hour", "an hour", "per hr"], true],
    ["Fixed price", ["fixed price", "fixed budget", "fixed cost", "per project", "fixed bid"], true],
    ["Contract-to-hire", ["contract to hire", "cth", "c2h", "temp to perm"], true],
    ["Project-based", ["project based", "short term", "long term contract", "one-time project", "one time project", "small project", "side project", "short project", "quick project", "paid project"], true],
    ["Temporary", ["temporary", "temp role", "interim"], false],
    ["Consulting", ["consulting", "consultant", "consultants", "consultancy"], false],
    ["Outsourcing", ["outsource", "outsourcing", "outsourced", "offshore", "nearshore", "staff augmentation", "staff aug", "dedicated team", "development agency", "dev agency", "software agency", "digital agency", "agency", "agencies", "dev shop", "software house", "software development company", "app development company", "web development company", "development company", "development partner", "tech partner", "technology partner", "outsourcing partner", "technical partner", "vendor", "vendors", "white label", "rfp", "rfq", "request for proposal", "request for proposals", "request for quote", "tender"], true]
  ];
  const ENG_RES = ENGAGEMENT.map(([tag, terms, strong]) => [tag, phraseRe(terms), strong]);
  const FULLTIME_RE = /\b(?:full[\s-]?time|permanent|perm (?:role|position|job)|fte|direct[\s-]hire)\b/;

  function engagementOf(a) {
    const t = a
      .replace(/\bsmart[\s-]+contracts?\b/g, blank)
      .replace(/\bcontracts?[\s-]+(?:management|manager|managers|lawyer|lawyers|attorney|law|administrator|administration|negotiation|negotiations|signing|renewal|renewals|review|drafting|lifecycle|analyst|specialist)\b/g, blank)
      .replace(/\b(?:employment|social)[\s-]+contracts?\b/g, blank)
      .replace(/\b(?:staffing|recruitment|recruiting|marketing|advertising|creative|travel|insurance)[\s-]+agenc(?:y|ies)\b/g, blank);
    const tags = [];
    let strong = false;
    for (const [tag, re, s] of ENG_RES) if (re.test(t)) { tags.push(tag); if (s) strong = true; }
    if (tags.includes("W2") && (tags.includes("Contract") || /\bw-?2 (?:contract|only|role|position)\b/.test(t))) strong = true;
    return { tags, strong, any: tags.length > 0, fullTime: FULLTIME_RE.test(t) };
  }

  // ---------- Seeker / seller signals ----------
  // [reason, regex, weight, kind]. kind: seeker | seller | hotlist | training
  const SUPPLY = [
    ["open to work", /#?open\s?to\s?work\b|#opentowork/, 3, "seeker"],
    ["says they are open to roles", /\b(?:i am|i'm|im|currently|now)\s+(?:also\s+)?open (?:to|for)\b|\bopen (?:to|for) (?:new|exciting|my next|fresh) (?:opportunit|roles?\b|positions?\b|challenges?\b)/, 3, "seeker"],
    ["says they are available", /\b(?:i am|i'm|im)\s+(?:currently\s+|now\s+|actively\s+|immediately\s+)?available\b/, 3, "seeker"],
    ["'available for hire / contract'", /\bavailable for (?:hire|freelance|contract|contracts|new|c2c|w2|corp)\b/, 2, "seeker"],
    ["asks to be hired", /\bhire me\b|\blet'?s work together\b/, 3, "seller"],
    ["job search story", /\b(?:laid off|layoffs? (?:hit|affected)|was impacted by|job hunt|job hunting|my job search|seeking referrals?|referral request|need a referral|refer me|my resume|my cv|resume attached|attached (?:is )?my (?:resume|cv))\b/, 2, "seeker"],
    ["candidate profile (notice period / CTC)", /(?:^|\n)[^a-z0-9\n]{0,8}(?:notice period|current ctc|expected ctc|ectc|cctc|preferred location|total experience|current location|current company|current employer)\s*[:\-]/, 3, "seeker"],
    ["describes themself as a freelancer", /\b(?:i am|i'm|im)\s+(?:a\s+|an\s+)?(?:freelance|freelancer|independent|self[\s-]employed)\b/, 2, "seller"],
    ["advertises services", /\b(?:my|our) (?:services|portfolio|expertise|gig|fiverr|upwork profile|case studies|rates|packages)\b|\bcheck out my\b|\bhire us\b|\bbook a (?:free )?(?:call|consultation|meeting) with (?:me|us)\b|\bget (?:a )?free (?:quote|consultation|estimate)\b|\bfree consultation\b/, 2, "seller"],
    ["agency describing what it offers", /\bwe (?:offer|provide|deliver|specialize|specialise|have (?:a )?team of|help (?:businesses|startups|companies|brands|clients))\b[^.!?\n]{0,80}\b(?:services|solutions|apps?|websites?|software|development|developers)\b/, 2, "seller"],
    ["offers to build for you", /\b(?:we|i) (?:can|could|will) (?:help (?:you|your)|build (?:you|your)|develop (?:you|your)|create (?:you|your)|deliver)\b|\bwe can help\b|\blet'?s (?:build|discuss your|talk about your)\b/, 2, "seller"],
    ["track-record pitch", /\b(?:we|our team|i) (?:have|has) (?:delivered|built|completed|launched|helped|shipped)\b|\b\d+\+? (?:happy|satisfied) clients\b/, 2, "seller"],
    ["hire dedicated developers ad", /\b(?:hire|get)\s+(?:dedicated|expert|skilled|top|vetted|certified|offshore)\s+[^.!?\n]{0,30}\b(?:developers?|engineers?|programmers?|team)\b/, 3, "seller"],
    ["asks 'are you looking for…?'", /\b(?:are you|r u)\s+(?:also\s+|still\s+)?(?:looking for|in need of|searching for|seeking|struggling to find|planning to (?:build|hire|launch))\b|\b(?:do|does) (?:you|your (?:company|business|startup|team)) (?:need|want|require)\b|\bneed (?:a|an) [^.!?\n]{0,40}\?\s*(?:we|i|let|contact|dm|hire|reach)/, 3, "seller"],
    ["'DM me for your project'", /\b(?:dm|message|contact|ping|reach out to|hit)\s+(?:me|us)\s+(?:up\s+)?(?:for|if you need|if you're looking for|if you are looking for)\s+(?:your|a|an|any)\s+(?:next\s+)?(?:project|website|app|web|mobile|development|business|startup|idea|software)/, 3, "seller"],
    ["bench / hotlist of consultants", /\bhot\s?lists?\b|\bbench (?:sales|consultants?|profiles?|candidates?|resources?|strength)\b|\b(?:available|w2|c2c|h1b|opt|ead|gc) (?:consultants?|candidates?|resources?|profiles?) (?:available|for c2c|for corp)\b|\bconsultants? (?:available|on (?:our |my )?bench)\b|\bon (?:my|our) bench\b|\bmy consultants?\b|\bour consultants? (?:are|is) available\b|\b(?:share|send|forward)\s+(?:your\s+|me\s+(?:your\s+)?|us\s+(?:your\s+)?)?(?:c2c\s+|w2\s+|open\s+|direct client\s+|latest\s+|hot\s+)*requirements?\b/, 4, "hotlist"],
    ["training / course advert", /\b(?:enroll|enrol|register|join|admissions? open|batch (?:starts|starting)|limited seats|free demo|demo class|live training)\b[^.!?\n]{0,60}\b(?:course|courses|training|bootcamp|batch|webinar|workshop|masterclass|class|program|programme)\b|\b(?:course|training|bootcamp|webinar|workshop|masterclass) (?:starts|starting|registration|link)\b/, 4, "training"]
  ];

  function supplySignals(a) {
    const out = { score: 0, labels: [], kinds: new Set() };
    for (const [label, re, w, kind] of SUPPLY) {
      if (re.test(a)) { out.score += w; out.labels.push(label); out.kinds.add(kind); }
    }
    return out;
  }

  // ---------- Who/what follows "looking for", "hiring", "need" … ----------
  const TRIGGER_RE = /\b(looking for|look for|searching for|search for|in search of|seeking|on the lookout for|hunting for|in need of|needs?|needed|requires?|required|requiring|wants?|wanted|recruiting|sourcing for|hiring(?![\s-]+(?:managers?|teams?|process|processes|freeze|market|landscape|trends?|decisions?|criteria|platforms?|needs|season|spree|tips|advice|journey)\b)|looking to (?:hire|engage|onboard|outsource|work with|partner with)|(?:want|need|plan|planning|would like|looking) to hire|openings? for|vacanc(?:y|ies) for|positions? for)\b/g;
  const HIRE_TRIGGER = /^(?:hiring|recruiting|sourcing for|needed|required|wanted|looking to (?:hire|engage|onboard|outsource|work with|partner with)|(?:want|need|plan|planning|would like|looking) to hire|openings? for|vacanc(?:y|ies) for|positions? for)$/;
  const words = (s) => new Set(s.split(/\s+/));
  const ROLE_STRONG = words("developer developers dev devs engineer engineers programmer programmers coder coders architect architects consultant consultants contractor contractors freelancer freelancers expert experts specialist specialists professional professionals tester testers analyst analysts scientist scientists designer designers administrator administrators dba sre sdet sdets lead manager managers team agency agencies company companies firm firms partner partners vendor vendors studio studios talent candidates candidate profiles resources resource ninja ninjas rockstar rockstars wizard wizards guru gurus hacker hackers");
  const ROLE_WEAK = words("someone somebody anyone person people individual individuals help assistance support folks");
  const ROLE_BIGRAMS = new Set(["dev shop", "software house", "scrum master", "product owner", "tech partner", "technical partner", "development partner", "it partner"]);
  const SEEKER_NOUNS = words("job jobs role roles position positions opportunity opportunities opening openings work gig gigs project projects client clients employment internship internships assignment assignments career referral referrals offer offers change challenge challenges placement placements requirement requirements leads");
  const SEEKER_AFTER_ROLE = words("job jobs role roles position positions opportunity opportunities gig gigs openings work");
  const GROUP_NOUN = /^(?:team|teams|company|companies|agency|agencies|firm|firms|startup)$/;
  const CONTINUE_IF_FOR = words("recommendation recommendations suggestion suggestions advice");
  const STOP = words("who that which to in at on with from by about if when where as so because but while since than into");
  const MODIFIERS = words("a an the one two three four five few couple of some multiple several more additional extra new next our my your their his her this these experienced senior sr junior jr mid mid-level midlevel level principal staff skilled talented highly strong dedicated reliable passionate qualified certified top best good great solid seasoned motivated hands-on handson proven trusted affordable remote onsite on-site hybrid local freelance freelancing contract contractual part-time full-time part full time temporary temp short-term long-term short long term hourly offshore nearshore independent external outsourced technical tech it software web mobile app application frontend front-end backend back-end front back end stack full-stack fullstack cloud data ai ml devops qa test testing automation embedded game ux ui for urgent urgently immediate immediately asap quick small large big reputable c2c w2 1099 us-based uk-based india-based based english-speaking");
  const TECH_TOKENS = new Set();
  for (const [, terms] of TECH) for (const term of terms) for (const w of term.split(/\s+/)) if (!ROLE_STRONG.has(w) && !ROLE_WEAK.has(w)) TECH_TOKENS.add(w);

  function objectSignals(a) {
    const demand = [], supply = [];
    let secondPerson = 0, m;
    TRIGGER_RE.lastIndex = 0;
    while ((m = TRIGGER_RE.exec(a))) {
      const trig = m[1], start = m.index, end = m.index + m[0].length;
      const before = a.slice(Math.max(0, start - 20), start);
      if (/\b(?:you|u|ya|your)\s+(?:also\s+|still\s+|ever\s+|currently\s+|now\s+|really\s+)?$/.test(before)) { secondPerson++; continue; }
      const hire = HIRE_TRIGGER.test(trig);
      let rest = a.slice(end, end + 160).replace(/^\s*[:\-]\s*/, (x) => " ".repeat(x.length));
      const cut = rest.search(/[!?;\n]|\.(?=\s|$)|:\s|\s-\s/);
      // "Looking for a developer?" is a sales pitch, not someone hiring.
      if (cut >= 0 && rest[cut] === "?" && !hire) { secondPerson++; continue; }
      if (cut >= 0) rest = rest.slice(0, cut);
      const toks = rest.split(/[\s,()[\]{}|]+/).map((t) => t.replace(/^["'*•]+|["'*:.]+$/g, "")).filter(Boolean);
      let unknown = 0, decided = null;
      for (let j = 0; j < toks.length && j < 10; j++) {
        const t = toks[j], nx = toks[j + 1];
        if (nx && ROLE_BIGRAMS.has(t + " " + nx)) { decided = { kind: "demand", strength: "strong", j: j + 1 }; break; }
        if (ROLE_STRONG.has(t) || ROLE_WEAK.has(t)) {
          if (!hire && nx && SEEKER_AFTER_ROLE.has(nx)) { decided = { kind: "supply", j: j + 1 }; break; }
          if (!hire && GROUP_NOUN.test(t)) {
            const after = toks.slice(j + 1, j + 5).join(" ");
            if (/^(?:\S+\s+){0,2}?(?:where i\b|to join\b|i can join|that (?:will|would) hire|to work (?:for|at)|who (?:will|would) hire)/.test(after)) { decided = { kind: "supply", j }; break; }
          }
          decided = { kind: "demand", strength: ROLE_WEAK.has(t) ? "medium" : "strong", j };
          break;
        }
        if (SEEKER_NOUNS.has(t) || ((t === "contract" || t === "contracts" || t === "freelance") && (!nx || STOP.has(nx) || nx === "for"))) {
          decided = hire ? { kind: "demand", strength: "strong", j } : { kind: "supply", j };
          break;
        }
        if (CONTINUE_IF_FOR.has(t) && nx === "for") { j++; continue; }
        if (STOP.has(t)) break;
        if (MODIFIERS.has(t) || TECH_TOKENS.has(t) || /^[\d$€£₹+#]/.test(t) || t.length <= 2) continue;
        if (++unknown > 2) break;
      }
      if (!decided) continue;
      const phrase = (a.slice(start, end) + " " + toks.slice(0, decided.j + 1).join(" ")).trim();
      let pos = 0;
      for (const t of toks.slice(0, decided.j + 1)) { const at = rest.indexOf(t, pos); if (at >= 0) pos = at + t.length; }
      (decided.kind === "demand" ? demand : supply).push({ phrase, strength: decided.strength || "strong", head: toks[decided.j] || "", trig, start, endIdx: end + pos });
    }
    return { demand, supply, secondPerson };
  }

  // ---------- Hiring signals that don't depend on the object ----------
  const DEMAND_STRONG = [
    ["'<role> needed'", /\b(?:developers?|engineers?|programmers?|consultants?|contractors?|freelancers?|architects?|experts?|specialists?|testers?|designers?|devs?|team)\s+(?:needed|wanted|required)\b/],
    ["hiring heading", /(?:^|\n)[^a-z0-9\n]{0,8}(?:now\s+|urgent(?:ly)?\s+|actively\s+)?(?:hiring|we(?:'re| are) hiring|job opening|job opportunity|new requirement|urgent requirement|immediate requirement|requirement|opening|vacancy|(?:contract|freelance|remote|c2c|part[\s-]time|consulting)\s+(?:role|position|opportunity|opening|requirement|project|gig|job))\s*[:!\-|]/],
    ["'we are hiring'", /\b(?:we(?:'re| are)|i(?:'m| am)|team is|company is|client is|startup is|we have been)\s+(?:now\s+|actively\s+|urgently\s+|currently\s+)?(?:hiring|recruiting)\b/],
    ["open position", /\bjob openings?\b|\bopen (?:positions?|roles?|requirements?)\b|\bpositions? (?:open|available)\b|\b(?:c2c|urgent|immediate|new|direct client|job|contract)\s+requirements?\b|\bvacanc(?:y|ies)\b/],
    ["RFP / RFQ", /\b(?:rfp|rfq|request for (?:proposals?|quotes?|quotations?)|call for proposals|tender)\b/],
    ["needs someone to build", /\b(?:need|needs|want|wants|looking for|seeking)\s+(?:someone|somebody|a developer|a dev|a team|an agency|a company|help|a freelancer|an expert|a programmer)\s+(?:who can|to)\s+(?:build|develop|create|design|fix|maintain|integrate|automate|migrate|convert|implement|set up|setup|deploy|scale|finish|complete|code|program)\b/],
    ["looking to outsource / hire", /\b(?:looking to|want to|planning to|need to|plan to)\s+(?:outsource|hire|engage|onboard)\b/]
  ];
  const DEMAND_MEDIUM = [
    ["asks for resumes", /\b(?:share|send|email|e-mail|mail|forward|drop|submit|dm)\s+(?:me\s+|us\s+)?(?:your\s+|ur\s+|the\s+)?(?:updated\s+|latest\s+)?(?:resumes?|cvs?|profiles?|portfolios?|github)\b/],
    ["asks interested people to reach out", /\binterested (?:candidates|consultants|folks|people|applicants|freelancers|developers|engineers|professionals|parties|agencies|vendors)\b|\bif (?:you(?:'re| are) )?interested\b/],
    ["apply link", /\bapply (?:here|now|via|at|through|using|on|below|today)\b|\b(?:application|apply) link\b|\bapply\s*[:\-]/],
    ["'DM me if interested'", /\b(?:dm|inbox|message|ping|reach out to|contact)\s+(?:me|us)\s+(?:if|for more|with your|asap|directly|for details)\b/],
    ["asks for comments", /\bcomment (?:below|"?interested"?|with)\b|\bdrop (?:a|your) (?:comment|cv|resume)\b/],
    ["hiring hashtag", /#(?:hiring|nowhiring|jobopening|jobopenings|recruiting|c2c|c2crequirements|c2cjobs|contractjobs|freelancejobs|remotejobs|jobalert|urgenthiring|wearehiring|freelanceopportunity|contractopportunity)\b/],
    ["start date", /\b(?:start(?:ing)? (?:date|asap|immediately)|immediate (?:start|joiners?)|asap start)\b/],
    ["lists requirements", /\b(?:must[\s-]have|nice[\s-]to[\s-]have|key skills|required skills|mandatory skills|primary skills|responsibilities|job description|jd)\s*[:\-]/]
  ];
  const FIELD_LINE = /(?:^|\n)[^a-z0-9\n]{0,8}(job\s*title|job\s*role|role|position|title|duration|contract\s*(?:duration|length|type)|job\s*type|employment\s*type|engagement|rate|pay\s*rate|bill\s*rate|budget|compensation|location|work\s*location|job\s*location|experience|exp|client|end\s*client|visa|work\s*authori[sz]ation|interview(?:\s*mode)?|mode\s*of\s*interview|work\s*mode|start\s*date|skills?|tech\s*stack)\s*[:\-]/g;

  function demandSignals(a) {
    const strong = [], medium = [];
    for (const [label, re] of DEMAND_STRONG) if (re.test(a)) strong.push(label);
    for (const [label, re] of DEMAND_MEDIUM) if (re.test(a)) medium.push(label);
    const fields = new Set();
    let m;
    FIELD_LINE.lastIndex = 0;
    while ((m = FIELD_LINE.exec(a))) fields.add(m[1].replace(/\s+/g, " "));
    if (fields.size >= 2) strong.push("job details (" + [...fields].slice(0, 4).join(", ") + ")");
    else if (fields.size === 1) medium.push("job detail line (" + [...fields][0] + ")");
    return { strong, medium, fields: fields.size };
  }

  // ---------- Poster type ----------
  const RECRUITER_TEXT = /\b(?:our|my) clients?\b|\bend client\b|\bfor (?:one of )?our (?:clients?|customers?)\b|\bimplementation partner\b|\bprime vendor\b|\bthrough (?:a|our) vendor\b/;
  const RECRUITER_HEAD = /\b(?:recruit\w*|talent (?:acquisition|partner|sourc\w*|scout\w*)|sourc(?:er|ing (?:specialist|lead|partner))|staffing|bench sales|us it|it recruit\w*|technical recruit\w*|hr|human resources|people (?:partner|operations)|delivery (?:manager|lead)|account manager|resource manager|bdm|business development (?:manager|executive|associate)|headhunter|placement)\b/;
  const DIRECT_HEAD = /\b(?:founder|co-?founder|ceo|cto|cio|coo|cpo|chief|owner|director|head of|vp|vice president|president|managing director|principal|engineering manager|product manager|product owner|project manager|program manager|tech lead|team lead|lead engineer|entrepreneur|startup)\b/;
  const DIRECT_TEXT = /\bwe at\b|\bour (?:startup|company|team|product|platform|app|business|organization|organisation|firm|saas|store|agency)\b|\bmy (?:startup|company|business|app|idea|platform|product|store|shop|website|agency)\b|\b(?:i'm|i am|we're|we are) building\b/;

  function clientTypeOf(post, a) {
    const head = normalizeText((post.author && post.author.headline) || "").toLowerCase();
    if (RECRUITER_TEXT.test(a)) return "Recruiter / staffing";
    if (post.author && post.author.type === "company") return "Company";
    if (RECRUITER_HEAD.test(head)) return "Recruiter / staffing";
    if (DIRECT_HEAD.test(head) || DIRECT_TEXT.test(a)) return "Direct client";
    return "Unknown";
  }

  // ---------- Requirement details ----------
  function fieldValue(text, names, max) {
    const re = new RegExp(`(?:^|\\n)[^a-z0-9\\n]{0,8}(?:${names})\\s*[:\\-]\\s*([^\\n]{1,160})`, "i");
    const m = text.match(re);
    return m ? tidy(m[1], max || 100) : "";
  }

  function workModeOf(a) {
    const modes = [];
    if (/\b(?:fully |100% |completely )?remote\b|\bwork from home\b|\bwfh\b|\bwork from anywhere\b|\banywhere in the world\b/.test(a) && !/\b(?:no|not) remote\b|\bnon-remote\b/.test(a)) modes.push("Remote");
    if (/\bhybrid\b/.test(a)) modes.push("Hybrid");
    if (/\bon[\s-]?site\b|\bin[\s-]office\b|\bwork from office\b|\bwfo\b/.test(a)) modes.push("Onsite");
    return modes;
  }

  const LIMITS = [
    ["US citizens / GC only", /\b(?:usc|us citizens?|u\.s\. citizens?|green card(?: holders?)?|gc)\b(?:\s*(?:\/|,|or|and)\s*(?:usc|us citizens?|gc|green card(?: holders?)?|gc[\s-]ead))*\s*(?:only|required|must)\b|\b(?:only|must be)\s+(?:usc|us citizens?|gc|green card)\b/],
    ["No C2C (W2 only)", /\bno c2c\b|\bnot? (?:open to )?c2c\b|\bc2c not\b|\bw-?2 only\b|\bonly w-?2\b|\bno third[\s-]part(?:y|ies)\b|\bno corp[\s-]to[\s-]corp\b/],
    ["No visa sponsorship", /\bno (?:visa )?sponsorship\b|\bnot (?:able to )?sponsor\b|\bcannot sponsor\b|\bno h-?1b\b/],
    ["Local candidates only", /\blocals? only\b|\blocal candidates?\b|\bmust be local\b|\bonly locals?\b|\bwithin commut\w+\b/],
    ["Security clearance", /\bclearance required\b|\bactive (?:secret|ts|top secret) clearance\b|\bts\/sci\b|\bpublic trust\b|\bsecret clearance\b/],
    ["Onsite only", /\bonsite only\b|\b100% onsite\b|\bno remote\b|\bfully onsite\b/]
  ];

  // "Urgent Requirement | .NET Developer | Contract (6 Months) | Pune" -> ".NET Developer"
  const ROLE_WORD = /\b(?:developer|engineer|programmer|consultant|architect|lead|tester|analyst|designer|administrator|admin|scientist|specialist|expert|manager|sdet|dba)s?\b/i;
  function roleFromLine(line) {
    const parts = String(line).split(/\s+[|•·–]\s+|\s+-\s+/).map((p) => p.replace(/^(?:urgent(?:ly)?\s+|immediate\s+|new\s+)?(?:hiring|requirement|opening|opportunity|we(?:'re| are) hiring)\s*[:!\-]?\s*/i, "").trim()).filter(Boolean);
    const pick = parts.find((p) => ROLE_WORD.test(p)) || parts[0] || "";
    return tidy(pick.split(/(?<=[a-z0-9)])\.\s/i)[0], 90);
  }

  function extractRequirement(text, a, demandPhrase) {
    const lower = a;
    let role = fieldValue(text, "job\\s*title|job\\s*role|role|position|title|opening|hiring for|requirement for", 100);
    if (!role && demandPhrase) {
      role = demandPhrase.replace(/^(?:looking for|look for|searching for|search for|in search of|seeking|on the lookout for|hunting for|in need of|needs?|needed|requires?|required|requiring|wants?|wanted|recruiting|sourcing for|hiring|looking to \w+(?: with)?|(?:want|need|plan|planning|would like|looking) to hire|openings? for|vacanc(?:y|ies) for|positions? for)\s+/i, "")
        .replace(/^(?:for\s+)?(?:a|an|the|one|two|few|some|multiple|several|our|my)\s+/i, "");
      role = tidy(role.charAt(0).toUpperCase() + role.slice(1), 100);
    }
    if (!role) {
      const m = text.match(/\b(?:requirement|opening|vacancy|position|opportunity|hiring)\s+for\s+(?:an?\s+|the\s+)?([^.,;:\n(|]{2,60}?\b(?:developers?|engineers?|programmers?|consultants?|architects?|testers?|designers?|analysts?|leads?|admins?|administrators?|scientists?|specialists?|experts?|sdets?))\b/i)
        || text.match(/([A-Za-z0-9.#+\/ -]{0,50}?\b(?:developers?|engineers?|programmers?|consultants?|contractors?|freelancers?|architects?|experts?|specialists?|testers?|designers?|devs?))\s+(?:needed|wanted|required)\b/i);
      if (m) role = tidy(m[1].replace(/^(?:urgent(?:ly)?|immediate(?:ly)?|hiring)\s+/i, ""), 100);
    }
    if (!role) role = roleFromLine(text.split("\n").find((l) => l.replace(/[^a-z]/gi, "").length > 8) || "");

    let duration = fieldValue(text, "duration|contract\\s*duration|contract\\s*length|length|term|project\\s*duration", 60);
    if (!duration) {
      const m = lower.match(/\b(\d{1,2}\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:months?|mos?|weeks?|wks?|years?|yrs?)\+?)(?!\s*(?:of\s+)?(?:experience|exp\b|relevant))[^.\n]{0,20}\b(?:contract|project|engagement|duration|assignment|extendable|extension|renewable|long|initial|role|position|gig|c2c|w2|freelance)\b/)
        || lower.match(/\b(?:contract|project|engagement|duration|assignment|initial)\b[^.\n]{0,15}\b(\d{1,2}\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:months?|mos?|weeks?|wks?|years?|yrs?)\+?)(?!\s*(?:of\s+)?(?:experience|exp\b))/);
      if (m) duration = m[1].replace(/\s+/g, " ");
    }

    let rate = fieldValue(text, "rate|pay\\s*rate|bill\\s*rate|hourly\\s*rate|pay|budget|compensation|salary|ctc", 60);
    if (!rate) {
      const m = text.match(/(?:[$€£₹]|\b(?:usd|eur|gbp|inr|aed|cad|aud|rs\.?)\s?)\s?\d[\d,]*(?:\.\d+)?\s?[kK]?(?:\s?(?:-|to)\s?(?:[$€£₹]|usd|inr)?\s?\d[\d,]*(?:\.\d+)?\s?[kK]?)?(?:\s?(?:\/|per|an?)\s?(?:hr|hour|h\b|day|week|month|mo\b|year|yr|annum|project))?/i)
        || text.match(/\b\d[\d,]*(?:\.\d+)?\s?(?:-|to)\s?\d[\d,]*(?:\.\d+)?\s?(?:lpa|lakhs?|k\b)(?:\s?(?:\/|per)\s?(?:month|annum|year))?/i)
        || text.match(/\b\d{2,4}\s?(?:\/hr|\/hour|per hour)\b/i);
      if (m) rate = tidy(m[0], 60);
    }

    let experience = fieldValue(text, "experience|exp|years of experience", 40);
    if (!experience) {
      const m = lower.match(/\b(\d{1,2}\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:years?|yrs?)\+?)\s*(?:of\s+)?(?:\w+\s+)?(?:experience|exp\b)/);
      if (m) experience = m[1].replace(/\s+/g, " ");
    }

    const location = fieldValue(text, "location|work\\s*location|job\\s*location|based\\s*in", 80);
    const endClient = fieldValue(text, "client|end\\s*client", 60);
    const limits = LIMITS.filter(([, re]) => re.test(lower)).map(([label]) => label);
    return { role, duration, rate, experience, location, endClient, limits };
  }

  // ---------- Contacts ----------
  const FREE_MAIL = words("gmail.com googlemail.com yahoo.com yahoo.co.in yahoo.in yahoo.co.uk ymail.com outlook.com outlook.in hotmail.com hotmail.co.uk live.com live.in msn.com icloud.com me.com mac.com aol.com protonmail.com proton.me pm.me zoho.com zohomail.com zohomail.in gmx.com gmx.de mail.com yandex.com yandex.ru rediffmail.com rocketmail.com qq.com 163.com 126.com tutanota.com hey.com fastmail.com");
  const BAD_EMAIL = /(?:^|\.)(?:example\.(?:com|org|net)|test\.com|domain\.com|email\.com|yourcompany\.com|company\.com|yourdomain\.com|sentry\.io|wixpress\.com)$/i;
  const FILE_TLD = /\.(?:png|jpe?g|gif|svg|webp|pdf|docx?|xlsx?|pptx?|zip|mp4)$/i;

  function deobfuscate(t) {
    return t
      .replace(/\s*[[({<]\s*(?:at|@)\s*[\])}>]\s*/gi, "@")
      .replace(/\s*[[({<]\s*(?:dot|\.)\s*[\])}>]\s*/gi, ".")
      .replace(/\b([a-z0-9._%+-]{2,})\s+at\s+([a-z0-9-]{2,})\s+dot\s+([a-z]{2,10})\s+dot\s+([a-z]{2,10})\b/gi, "$1@$2.$3.$4")
      .replace(/\b([a-z0-9._%+-]{2,})\s+at\s+([a-z0-9-]{2,})\s+dot\s+([a-z]{2,10})\b/gi, "$1@$2.$3")
      .replace(/\b([a-z0-9._%+-]{2,})\s+at\s+((?:gmail|yahoo|outlook|hotmail|icloud|protonmail|proton|live|rediffmail)\.(?:com|in|co\.in|co\.uk|me))\b/gi, "$1@$2")
      .replace(/\b([a-z0-9._%+-]+)\s+@\s*([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b|\b([a-z0-9._%+-]+)\s*@\s+([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/gi, (m, a1, b1, a2, b2) => `${a1 || a2}@${b1 || b2}`);
  }

  function extractEmails(text, links) {
    const found = [];
    const add = (e) => {
      const v = String(e || "").toLowerCase().replace(/^mailto:/, "").split("?")[0].replace(/[.,;:]+$/, "");
      if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/.test(v)) return;
      const domain = v.split("@")[1];
      if (BAD_EMAIL.test(domain) || FILE_TLD.test(v) || /^(?:no-?reply|do-?not-?reply|noreply)@/.test(v)) return;
      if (!found.some((x) => x.value === v)) found.push({ value: v, kind: FREE_MAIL.has(domain) ? "free" : "company" });
    };
    for (const m of deobfuscate(text).match(EMAIL_RE) || []) add(m);
    for (const l of links || []) if (/^mailto:/i.test(l.href || "")) add(l.href);
    return found.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === "company" ? -1 : 1));
  }

  const REGION_HINTS = [
    ["IN", /\b(?:india|indian|bangalore|bengaluru|hyderabad|pune|chennai|mumbai|delhi|ncr|noida|gurgaon|gurugram|kolkata|ahmedabad|kochi|cochin|jaipur|indore|chandigarh|coimbatore|trivandrum|thiruvananthapuram|lucknow|nagpur|vadodara|bhubaneswar|mohali|lpa|lakhs?|inr)\b|₹|\+91/],
    ["US", /\b(?:usa|u\.s\.a?|united states|us[\s-]based|c2c|w-?2|1099|usc|green card|h-?1b|new york|nyc|california|texas|florida|chicago|seattle|boston|atlanta|dallas|austin|houston|san francisco|bay area|new jersey|virginia|est|pst|cst)\b|\$|\+1[\s(-]/],
    ["GB", /\b(?:uk|united kingdom|london|manchester|birmingham|edinburgh|glasgow|ir35|england|scotland)\b|£|\+44/],
    ["AE", /\b(?:uae|dubai|abu dhabi|sharjah|aed)\b|\+971/],
    ["CA", /\b(?:canada|toronto|vancouver|montreal|ottawa|calgary)\b/],
    ["AU", /\b(?:australia|sydney|melbourne|brisbane|perth)\b/],
    ["SA", /\b(?:saudi|ksa|riyadh|jeddah|dammam)\b/],
    ["PK", /\b(?:pakistan|lahore|karachi|islamabad|rawalpindi)\b/],
    ["SG", /\bsingapore\b/],
    ["DE", /\b(?:germany|berlin|munich|hamburg|frankfurt)\b/],
    ["NL", /\b(?:netherlands|amsterdam|rotterdam)\b/],
    ["NG", /\b(?:nigeria|lagos|abuja)\b/],
    ["PH", /\b(?:philippines|manila|cebu)\b/]
  ];
  const regionHints = (lower) => REGION_HINTS.filter(([, re]) => re.test(lower)).map(([cc]) => cc);

  function regionFor(raw, digits, hints) {
    const r = raw.trim();
    const nanp = /^\(?\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}$/.test(r) || /^1[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/.test(r);
    const indian = /^0?[6-9]\d{9}$/.test(digits) || /^\d{5}[\s-]\d{5}$/.test(r);
    if (nanp && (hints.includes("US") || hints.includes("CA") || !hints.length)) return hints.includes("CA") && !hints.includes("US") ? "CA" : "US";
    if (indian && (hints.includes("IN") || !hints.length)) return "IN";
    if (hints.length === 1) return hints[0];
    if (hints.length > 1) return nanp ? "US" : indian ? "IN" : hints[0];
    return null;
  }

  function extractPhones(text, links, lower) {
    const lp = phoneLib();
    if (!lp) return [];
    const out = [];
    const add = (num, raw, whatsapp) => {
      if (!num || !num.isValid()) return;
      const e164 = num.number;
      const prev = out.find((p) => p.e164 === e164);
      if (prev) { prev.whatsapp = prev.whatsapp || whatsapp; return; }
      out.push({ raw: raw.trim(), e164, intl: num.formatInternational(), country: num.country || "", whatsapp: !!whatsapp });
    };
    // WhatsApp and tel: links
    const hrefs = (links || []).map((l) => l.href || "").concat(text.match(URL_RE) || []);
    for (const h of hrefs) {
      const w = h.match(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=|whatsapp:\/\/send\?phone=)\+?(\d{8,15})/i);
      if (w) { try { add(lp.parsePhoneNumberFromString("+" + w[1]), "+" + w[1], true); } catch (e) { /* skip */ } }
      const tel = h.match(/^tel:([+\d\s().-]{8,20})/i);
      if (tel) { try { add(lp.parsePhoneNumberFromString(tel[1].trim().replace(/^00/, "+"), "US"), tel[1], false); } catch (e) { /* skip */ } }
    }
    const t = text.replace(URL_RE, blank).replace(EMAIL_RE, blank);
    const tl = t.toLowerCase();
    const hints = regionHints(lower || tl);
    const spans = new Map();
    const collect = (region) => {
      let found = [];
      try { found = lp.findPhoneNumbersInText(t, region || undefined); } catch (e) { found = []; }
      for (const m of found) if (!spans.has(m.startsAt)) spans.set(m.startsAt, m);
    };
    collect(null);
    for (const r of (hints.length ? hints.slice(0, 3) : ["US", "IN"])) collect(r);

    for (const m of [...spans.values()].sort((x, y) => x.startsAt - y.startsAt)) {
      const raw = t.slice(m.startsAt, m.endsAt);
      const digits = raw.replace(/\D/g, "");
      const before = tl.slice(Math.max(0, m.startsAt - 10), m.startsAt);
      const after = tl.slice(m.endsAt, m.endsAt + 16);
      const near = tl.slice(Math.max(0, m.startsAt - 50), Math.min(tl.length, m.endsAt + 30));
      const whatsapp = /whats\s?app|\bwa\b/.test(near);
      let num = m.number;
      if (!/^\s*(?:\+|00)/.test(raw)) {
        if (digits.length > 11 || (digits.length === 11 && !/^[01]/.test(digits)) || digits.length < 10) continue;
        if (/\d{5,}\s*-\s*\d{5,}/.test(raw)) continue; // ranges such as 120000-150000
        if (/[$€£₹]\s*$|\b(?:usd|inr|rs\.?|eur|gbp|aed|ctc|salary|budget|rate|pay|id|ref|job|req)\W*$/.test(before)) continue;
        if (/^\s*(?:k\b|lpa|lakhs?|lacs?|years?|yrs?|months?|\/|per\b|usd|inr|\$|%|employees|users|followers|views|downloads)/.test(after)) continue;
        const ctx = tl.slice(Math.max(0, m.startsAt - 40), m.startsAt);
        const phoneCtx = /(?:phone|\bph\b|mob(?:ile)?|cell|call|\btel\b|contact|whats\s?app|\bwa\b|reach|text|sms|number|\bno\b|#|:)\W*\S*\W*$/.test(ctx) || whatsapp;
        const grouped = /^\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}$|^\d{5}[\s-]\d{5}$|^\d{4}[\s-]\d{3}[\s-]\d{3,4}$|^0\d{2,4}[\s-]\d{6,8}$|^1[\s.-]\d{3}[\s.-]\d{3}[\s.-]\d{4}$/.test(raw.trim());
        if (!phoneCtx && !grouped && !/^[6-9]\d{9}$/.test(digits)) continue;
        const region = regionFor(raw, digits, hints);
        if (!region) continue;
        try { num = lp.parsePhoneNumberFromString(raw, region); } catch (e) { num = null; }
      }
      add(num, raw, whatsapp);
    }
    if (out.length === 1 && /whats\s?app/.test(tl)) out[0].whatsapp = true;
    return out;
  }

  const PLATFORM_HOSTS = /(?:^|\.)(?:linkedin\.com|lnkd\.in|bit\.ly|tinyurl\.com|t\.co|x\.com|twitter\.com|facebook\.com|fb\.com|instagram\.com|youtube\.com|youtu\.be|medium\.com|google\.com|goo\.gl|forms\.gle|calendly\.com|cal\.com|wa\.me|whatsapp\.com|github\.com|gitlab\.com|notion\.so|typeform\.com|jotform\.com|airtable\.com|upwork\.com|fiverr\.com|freelancer\.com|indeed\.com|glassdoor\.com|naukri\.com|dice\.com|greenhouse\.io|lever\.co|workable\.com|ashbyhq\.com|smartrecruiters\.com|bamboohr\.com|recruitee\.com|jobvite\.com|icims\.com|myworkdayjobs\.com|breezy\.hr|zohorecruit\.com|wellfound\.com|angel\.co)$/i;

  function linkKind(url) {
    let host = "", path = "";
    try { const u = new URL(/^https?:/i.test(url) ? url : "https://" + url); host = u.hostname.replace(/^www\./, ""); path = u.pathname; } catch (e) { return "other"; }
    if (/(?:^|\.)lnkd\.in$|(?:^|\.)bit\.ly$|tinyurl\.com$|(?:^|\.)t\.co$/.test(host)) return "shortlink";
    if (/linkedin\.com$/.test(host)) {
      if (/^\/jobs\/view\//.test(path)) return "apply";
      if (/^\/in\//.test(path)) return "person";
      if (/^\/(?:company|showcase|school)\//.test(path)) return "company";
      if (/^\/feed\/hashtag|^\/search/.test(path)) return "hashtag";
      return "linkedin";
    }
    if (/wa\.me$|whatsapp\.com$/.test(host)) return /chat\.whatsapp\.com$/.test(host) ? "whatsapp-group" : "whatsapp";
    if (/forms\.gle$|docs\.google\.com$|typeform\.com$|jotform\.com$|forms\.office\.com$|airtable\.com$|tally\.so$/.test(host) && (host !== "docs.google.com" || /\/forms\//.test(path))) return "form";
    if (/calendly\.com$|(?:^|\.)cal\.com$|zcal\.co$|tidycal\.com$/.test(host)) return "calendar";
    if (/greenhouse\.io$|lever\.co$|workable\.com$|ashbyhq\.com$|smartrecruiters\.com$|bamboohr\.com$|recruitee\.com$|jobvite\.com$|icims\.com$|myworkdayjobs\.com$|breezy\.hr$|zohorecruit\.com$|wellfound\.com$/.test(host) || /\/(?:careers?|jobs?|apply)(?:\/|$)/i.test(path)) return "apply";
    if (PLATFORM_HOSTS.test(host)) return "other";
    return "website";
  }

  function extractLinks(text, links) {
    const seen = new Set(), out = [];
    const push = (href, label) => {
      let u = String(href || "").trim().replace(/[.,;:!?)]+$/, "");
      if (!u || /^(?:mailto|tel|javascript):/i.test(u)) return;
      if (!/^https?:\/\//i.test(u)) u = "https://" + u;
      const key = u.replace(/\/+$/, "").toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const kind = linkKind(u);
      if (kind === "hashtag" || kind === "linkedin") return;
      out.push({ url: u, kind, text: tidy(label || "", 80) });
    };
    for (const l of links || []) push(l.href, l.text);
    for (const m of text.match(URL_RE) || []) push(m, "");
    return out;
  }

  function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch (e) { return ""; } }

  function extractContacts(text, links, lower) {
    const l = lower || text.toLowerCase();
    const emails = extractEmails(text, links);
    const phones = extractPhones(text, links, l);
    const linkList = extractLinks(text, links);
    const whatsapp = phones.filter((p) => p.whatsapp).map((p) => p.e164);
    let preferred;
    if (/\bwhats\s?app\b/.test(l) && whatsapp.length) preferred = "WhatsApp";
    else if (emails.length && /\b(?:email|e-mail|mail|send|share|forward|drop)\b[^.\n]{0,40}\b(?:resume|cv|profile|details|portfolio|proposal|quote)|\b(?:resume|cv|profile|proposals?)\b[^.\n]{0,30}\b(?:to|at)\b/.test(l)) preferred = "Email";
    else if (phones.length && /\b(?:call|ring|phone)\b/.test(l)) preferred = "Phone";
    else if (!emails.length && /\b(?:dm|inbox|direct message|message me|ping me|comment (?:below|"?interested"?)|drop a comment)\b/.test(l)) preferred = "LinkedIn DM/comment";
    else if (emails.length) preferred = "Email";
    else if (whatsapp.length) preferred = "WhatsApp";
    else if (phones.length) preferred = "Phone";
    else if (linkList.some((x) => x.kind === "apply" || x.kind === "form")) preferred = "Apply link";
    else preferred = "LinkedIn DM/comment";
    const companyEmail = emails.find((e) => e.kind === "company");
    const site = linkList.find((x) => x.kind === "website");
    const companyDomain = companyEmail ? companyEmail.value.split("@")[1] : site ? hostOf(site.url) : "";
    return { emails, phones, whatsapp, links: linkList, preferred, companyDomain };
  }

  // ---------- Time and identity ----------
  function postTimeFromUrn(urn) {
    const m = String(urn || "").match(/(\d{15,22})/);
    if (!m || typeof BigInt !== "function") return null;
    try {
      const ms = Number(BigInt(m[1]) >> BigInt(22));
      return ms > Date.UTC(2012, 0, 1) && ms < Date.now() + 86400000 ? ms : null;
    } catch (e) { return null; }
  }

  function relTimeToMs(rel, now) {
    const m = String(rel || "").toLowerCase().match(/(\d+)\s*(mo|yr|y|w|d|h|hr|m|min|s)\b/);
    if (!m) return null;
    const n = +m[1];
    const unit = { s: 1e3, m: 6e4, min: 6e4, h: 36e5, hr: 36e5, d: 864e5, w: 6048e5, mo: 2592e6, y: 31536e6, yr: 31536e6 }[m[2]];
    return (now || Date.now()) - n * unit;
  }

  function fingerprint(text) {
    const t = normalizeText(text).toLowerCase().replace(URL_RE, " ").replace(EMAIL_RE, " ")
      .replace(/#\w+/g, " ").replace(/\+?\d[\d\s().-]{7,}\d/g, " ").replace(/[^a-z0-9]+/g, " ").trim().slice(0, 600);
    if (t.length < 80) return "";
    return hash32(t, 0x811c9dc5) + hash32(t, 0x5bd1e995);
  }

  function companyOf(post, text) {
    const fromLine = fieldValue(text, "company|company\\s*name|organi[sz]ation|hiring\\s*company", 80);
    if (fromLine) return fromLine;
    if (post.author && post.author.type === "company" && post.author.name) return tidy(post.author.name, 80);
    const mention = (post.mentions || []).find((x) => x.type === "company" && x.name);
    if (mention) return tidy(mention.name, 80);
    const head = normalizeText((post.author && post.author.headline) || "");
    const m = head.match(/\b(?:at|@)\s+([^|·•,(]{2,60})/i);
    if (m && !/\b(?:self[\s-]?employed|freelanc|looking|open to|seeking)\b/i.test(m[1])) return tidy(m[1], 80);
    return "";
  }

  // ---------- Classifier ----------
  const REASONS = {
    promoted: "Promoted post (advert)",
    too_short: "Too little text to judge",
    not_software: "Not about software work",
    hotlist: "Bench/hotlist: consultants offered for hire",
    training: "Training or course advert",
    seeker: "Job seeker or freelancer looking for work",
    seller: "Freelancer or agency advertising its services",
    no_hiring_intent: "No sign that the poster is hiring",
    cofounder: "Co-founder search (usually equity, not paid work)",
    unpaid: "Unpaid or equity-only work",
    fulltime: "Full-time/permanent job, no contract or freelance terms",
    no_contract_signal: "No contract, freelance or outsourcing terms",
    recruiter_excluded: "Recruiter/staffing post (excluded in settings)",
    not_remote: "Not remote (remote-only is on)",
    duplicate: "Same post or text already saved"
  };

  function classifyPost(post, opts) {
    const o = liOptions(opts);
    const text = normalizeText(post && post.text);
    const lower = text.toLowerCase();
    const a = analysisText(lower);
    const reasons = [];
    const reject = (reason, detail) => ({
      label: "rejected", reason, reasonText: REASONS[reason] + (detail ? `: ${detail}` : ""), confidence: "low",
      reasons: reasons.concat(REASONS[reason] + (detail ? ` (${detail})` : "")), text
    });

    if (post && post.promoted) return reject("promoted");
    if (text.replace(/[^a-z]/gi, "").length < 25) return reject("too_short");

    const tech = techTags(a);
    if (!tech.length) return reject("not_software");

    const sup = supplySignals(a);
    const obj = objectSignals(a);
    const dem = demandSignals(a);
    const eng = engagementOf(a);

    const demandStrong = dem.strong.length + obj.demand.filter((d) => d.strength === "strong").length;
    const demandMedium = dem.medium.length + obj.demand.filter((d) => d.strength !== "strong").length;
    const supplyScore = sup.score + 3 * obj.supply.length + Math.min(obj.secondPerson, 2);
    const firstDemand = obj.demand[0];

    if (firstDemand) reasons.push(`Hiring intent: "${firstDemand.phrase}"`);
    for (const s of dem.strong) reasons.push(`Hiring signal: ${s}`);
    if (dem.medium.length) reasons.push(`Also: ${dem.medium.join(", ")}`);
    if (obj.supply.length) reasons.push(`Seeker wording: "${obj.supply[0].phrase}"`);
    for (const s of sup.labels) reasons.push(`Seeker/seller signal: ${s}`);
    if (obj.secondPerson) reasons.push(`Talks to the reader ("you need / are you looking"): ${obj.secondPerson}x`);

    if (sup.kinds.has("hotlist")) return reject("hotlist");
    if (sup.kinds.has("training") && demandStrong === 0) return reject("training");
    if (/\b(?:unpaid|equity[\s-]only|for exposure|volunteer(?:ing)? basis|no pay)\b/.test(a)) return reject("unpaid");
    if (/\b(?:looking for|seeking|need|searching for|hiring|find)\s+(?:a\s+|an\s+|our\s+)?(?:technical\s+|tech\s+|cto\s+)?co-?founders?\b/.test(a)
      && !/\b(?:paid|salary|stipend|hourly|per hour|budget|contract|freelance)\b|[$€£₹]\s?\d/.test(a)) return reject("cofounder");
    if (supplyScore >= 3 && demandStrong === 0) {
      const sellerHead = obj.supply.some((s) => /^(?:clients?|projects?|leads)$/.test(s.head));
      const sellerish = sup.kinds.has("seller") || sellerHead || (!sup.kinds.has("seeker") && obj.secondPerson > 0);
      return reject(sellerish ? "seller" : "seeker", (obj.supply[0] && `"${obj.supply[0].phrase}"`) || sup.labels[0]);
    }
    if (demandStrong === 0 && demandMedium < 2) return reject("no_hiring_intent");
    if (!eng.any) return o.skipFullTimeOnly ? reject(eng.fullTime ? "fulltime" : "no_contract_signal") : finalize();
    if (!eng.strong && eng.fullTime && o.skipFullTimeOnly) return reject("fulltime", eng.tags.join(", "));
    return finalize();

    function finalize() {
      const clientType = clientTypeOf(post, a);
      if (!o.includeRecruiters && clientType === "Recruiter / staffing") return reject("recruiter_excluded");
      const workMode = workModeOf(a);
      if (o.remoteOnly && !workMode.includes("Remote")) return reject("not_remote");
      if (eng.tags.length) reasons.push(`Engagement: ${eng.tags.join(", ")}`);

      let label = "employer", confidence;
      if (supplyScore >= 3) { label = "review"; confidence = "low"; reasons.push("Mixed signals: reads partly like someone offering services"); }
      else if (demandStrong === 0) { label = "review"; confidence = "low"; reasons.push("Only weak hiring signals"); }
      else if (supplyScore > 0) confidence = "medium";
      else if (eng.strong && (demandStrong >= 2 || demandMedium >= 1 || clientType !== "Unknown")) confidence = "high";
      else confidence = "medium";

      const requirement = extractRequirement(text, a, firstDemand && text.slice(firstDemand.start, firstDemand.endIdx));
      const contacts = extractContacts(text, post.links, lower);
      requirement.engagement = eng.tags;
      requirement.workMode = workMode;
      let score = { high: 80, medium: 60, low: 35 }[confidence];
      if (contacts.emails.length) score += contacts.emails[0].kind === "company" ? 12 : 8;
      if (contacts.phones.length) score += 5;
      if (workMode.includes("Remote")) score += 3;
      return {
        label, confidence, clientType, reasons, tech, requirement, contacts,
        company: companyOf(post, text), companyDomain: contacts.companyDomain,
        score: Math.min(score, 100), text
      };
    }
  }

  return {
    LI_DEFAULTS, QUERIES, REASONS, TECH,
    liOptions, buildQueries, searchUrl, normalizeText, techTags, engagementOf, supplySignals, objectSignals,
    demandSignals, clientTypeOf, workModeOf, extractRequirement, extractEmails, extractPhones, extractLinks, extractContacts,
    linkKind, postTimeFromUrn, relTimeToMs, fingerprint, companyOf, classifyPost, hash32
  };
});
