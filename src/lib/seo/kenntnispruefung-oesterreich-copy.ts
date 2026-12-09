/**
 * Copy for the Austria-first hub /kenntnispruefung-oesterreich (ledger kr-1,
 * spec reports/backlog-out/a-kr-reads-1208/SPEC-KR1.md, unit 1).
 *
 * Rules held here: the exam is Austrian (the German procedure is named only in
 * the contrast block and in the direct answer and first FAQ, which say it is a
 * separate procedure); Sie in German; no dash characters; no price (only the
 * pointer to /pricing); no medical claim; every official figure carries its
 * source link and the read date through HUB_READ_ON; no sitting date is typed
 * here (the page renders them from OFFICIAL_SITTINGS). Arabic is a draft behind
 * its own flag (KP_OESTERREICH_AR_ENABLED) until the Review Desk has passed it.
 * Facts F1 to F12: reports/backlog-out/a-hub-oesterreich-1208/facts-2026-12-08.md.
 */

export type HubLang = "de" | "en" | "ar";
type L3 = Record<HubLang, string>;

/** ISO date the official sources behind this page were read (rendered as "Stand"). */
export const HUB_READ_ON = "2026-12-08"; // date-ok: source read stamp, not an exam date

export const HUB_PATH = "/kenntnispruefung-oesterreich";
export const HUB_URL = `https://medpruf.com${HUB_PATH}`;

export const HUB_SOURCES = {
  merkblatt: "https://www.meduniwien.ac.at/web/fileadmin/content/serviceeinrichtungen/studienabteilung/studium/nostrifikation/pdf/Merkblatt_Nostri_Human_VS_1._9._2026-1.pdf",
  nostri: "https://www.meduniwien.ac.at/web/studium-weiterbildung/nostrifizierung/",
  antrag: "https://www.meduniwien.ac.at/web/studium-weiterbildung/nostrifizierung/antragstellung/",
  ermittlung: "https://www.meduniwien.ac.at/web/studium-weiterbildung/nostrifizierung/ermittlungsverfahren/",
  pruefungen: "https://www.meduniwien.ac.at/web/studium-weiterbildung/nostrifizierung/pruefungen/",
  graz: "https://www.medunigraz.at/en/study-guidance/nostrification",
  imed: "https://www.i-med.ac.at/studium-services/media/Termine-Stichprobentest-2027-1.pdf",
  aerztekammer: "https://www.aerztekammer.at/aerztliche-taetigkeit-in-oesterreich",
  gesetz: "https://www.gesetze-im-internet.de/_appro_2002/__37.html",
} as const;
export type HubSourceKey = keyof typeof HUB_SOURCES;

export interface HubSource { key: HubSourceKey; label: L3 }
const src = (key: HubSourceKey, de: string, en: string, ar: string): HubSource => ({ key, label: { de, en, ar } });
const S = {
  merkblatt: src("merkblatt", "MedUni Wien, Merkblatt Humanmedizin (1. 9. 2026)", "MedUni Vienna, Merkblatt for human medicine (1 Sep 2026)", "ميد يوني فيينا، نشرة الطب البشري (1 سبتمبر 2026)"),
  antrag: src("antrag", "MedUni Wien, Antragstellung", "MedUni Vienna, application", "ميد يوني فيينا، تقديم الطلب"),
  ermittlung: src("ermittlung", "MedUni Wien, Ermittlungsverfahren", "MedUni Vienna, investigation procedure", "ميد يوني فيينا، إجراءات التحقق"),
  aerztekammer: src("aerztekammer", "Österreichische Ärztekammer, Ärztliche Tätigkeit in Österreich", "Austrian Medical Chamber, practising in Austria", "الغرفة الطبية النمساوية، العمل كطبيب في النمسا"),
  gesetz: src("gesetz", "Gesetze im Internet, § 37 ApprO (Deutschland)", "Gesetze im Internet, section 37 ApprO (Germany)", "القانون الألماني، المادة 37 من لائحة الترخيص (ألمانيا)"),
  imed: src("imed", "MedUni Innsbruck, Termine Stichprobentest 2027", "MedUni Innsbruck, Stichprobentest dates 2027", "ميد يوني إنسبروك، مواعيد اختبار العينة 2027"),
  graz: src("graz", "MedUni Graz, Nostrifizierung", "MedUni Graz, nostrification", "ميد يوني غراتس، معادلة الشهادة"),
  nostri: src("nostri", "MedUni Wien, Nostrifizierung", "MedUni Vienna, nostrification", "ميد يوني فيينا، معادلة الشهادة"),
  pruefungen: src("pruefungen", "MedUni Wien, Prüfungen (SIP und Ergänzungsprüfungen)", "MedUni Vienna, exams (SIP and supplementary exams)", "ميد يوني فيينا، الامتحانات (SIP والامتحانات التكميلية)"),
} as const;

export interface HubFact { text: L3; source: HubSource }
export interface HubStep { title: L3; text: L3; source: HubSource }
export interface HubBranch { who: L3; route: L3; source: HubSource }
export interface HubFaq { q: L3; a: L3; source: HubSource }

export const HUB_COPY = {
  meta: {
    title: "Kenntnisprüfung in Österreich? Nostrifizierung, Stichprobentest und Ärzteliste erklärt",
    description: "Der österreichische Weg für Ärztinnen und Ärzte mit Abschluss außerhalb des EWR: Nostrifizierung, Stichprobentest, Ergänzungsprüfungen und Ärzteliste, mit Links zu den offiziellen Quellen.",
    keywords: ["Kenntnisprüfung Österreich", "Nostrifizierung Medizin Österreich", "Arzt Anerkennung Österreich", "Stichprobentest", "Ärzteliste"],
  },
  kicker: {
    de: "Österreich · Nostrifizierung · Stichprobentest",
    en: "Austria · Nostrification · Stichprobentest",
    ar: "النمسا · معادلة الشهادة · اختبار العينة",
  } as L3,
  h1: {
    de: "Kenntnisprüfung Österreich: der Weg über die Nostrifizierung",
    en: "Kenntnisprüfung in Austria: the route through nostrification",
    ar: "ما يُسمى «Kenntnisprüfung» في النمسا: الطريق عبر معادلة الشهادة (Nostrifizierung)",
  } as L3,
  answerHeading: { de: "Die kurze Antwort", en: "The short answer", ar: "الإجابة المختصرة" } as L3,
  answer: {
    de: "Wer ein Medizinstudium außerhalb des EWR abgeschlossen hat, lässt es in Österreich durch die Nostrifizierung an der MedUni Wien, Graz oder Innsbruck anerkennen; dabei kann ein Stichprobentest Teil des Verfahrens sein, und der Bescheid legt danach individuelle Prüfungen fest. Die Eintragung in die Ärzteliste ist ein eigener, späterer Schritt bei der Ärztekammer. Die Kenntnisprüfung, die Sie in Suchergebnissen aus Deutschland finden, ist ein eigenes Verfahren in Deutschland.",
    en: "If you finished your medical degree outside the EEA, Austria recognises it through nostrification (Nostrifizierung) at MedUni Vienna, Graz or Innsbruck. A Stichprobentest may be part of it, and the decision letter (Bescheid) then sets individual exams. Entry in the Ärzteliste is a separate, later step with the Medical Chamber. The Kenntnisprüfung you find in search results from Germany is a separate procedure in Germany.",
    ar: "إذا حصلت على شهادة الطب من خارج المنطقة الاقتصادية الأوروبية، فالنمسا تعترف بها عن طريق المعادلة (Nostrifizierung) في ميد يوني فيينا أو غراتس أو إنسبروك. ممكن يكون اختبار العينة (Stichprobentest) جزءًا من الإجراءات، وبعدها يحدد القرار الرسمي (Bescheid) امتحانات فردية لكل متقدم. القيد في قائمة الأطباء (Ärzteliste) خطوة منفصلة ولاحقة لدى الغرفة الطبية. أما «Kenntnisprüfung» اللي بتلاقيها في نتائج البحث الألمانية فهي إجراء مستقل في ألمانيا.",
  } as L3,
  disclaimer: {
    de: "Allgemeine Information, keine Rechtsberatung. Verbindlich sind die Angaben der Universität und Ihr Bescheid.",
    en: "General information, not legal advice. The university's statements and your Bescheid are binding.",
    ar: "معلومات عامة وليست استشارة قانونية. المعتمد هو ما تعلنه الجامعة والقرار الرسمي الخاص بك.",
  } as L3,

  branchesHeading: { de: "Welcher Weg gilt für Sie?", en: "Which route applies to you?", ar: "أي طريق ينطبق عليك؟" } as L3,
  branchesNote: {
    de: "Die Ärztekammer führt drei getrennte Anträge. Keiner davon ist eine Eintragung in die Ärzteliste.",
    en: "The Medical Chamber lists three separate applications. None of them is an entry in the Ärzteliste.",
    ar: "الغرفة الطبية تعرض ثلاثة طلبات منفصلة. ولا واحد منها يعني القيد في قائمة الأطباء.",
  } as L3,
  branches: [
    {
      who: { de: "Abschluss aus dem EWR", en: "Degree from the EEA", ar: "شهادة من المنطقة الاقتصادية الأوروبية" },
      route: {
        de: "Antrag auf Anerkennung einer EWR-Berufsqualifikation bei der Österreichischen Ärztekammer. Ob eine automatische Anerkennung möglich ist, ergibt sich aus der Rechtsgrundlage, die die Ärztekammer nennt.",
        en: "Apply to the Austrian Medical Chamber for recognition of an EEA professional qualification. Whether automatic recognition is possible follows from the legal basis the Chamber names.",
        ar: "تقديم طلب للغرفة الطبية النمساوية للاعتراف بمؤهل مهني من المنطقة الأوروبية. هل الاعتراف تلقائي أم لا يتحدد حسب الأساس القانوني الذي تذكره الغرفة.",
      },
      source: S.aerztekammer,
    },
    {
      who: { de: "Abschluss aus einem Drittland, bereits in einem EWR-Staat anerkannt", en: "Third-country degree already recognised in an EEA state", ar: "شهادة من دولة خارج المنطقة الأوروبية سبق الاعتراف بها في دولة أوروبية" },
      route: {
        de: "Die Ärztekammer bietet einen Antrag auf nicht automatische Anerkennung einer EWR-Berufsqualifikation an. Ob er für Sie in Frage kommt und unter welchen Bedingungen, legt die Ärztekammer fest.",
        en: "The Medical Chamber offers an application for non-automatic recognition of an EEA professional qualification. Whether it is open to you and on what conditions is for the Chamber to decide.",
        ar: "الغرفة الطبية تتيح طلبًا للاعتراف غير التلقائي بمؤهل مهني من المنطقة الأوروبية. الغرفة هي اللي تحدد هل ينطبق عليك وبأي شروط.",
      },
      source: S.aerztekammer,
    },
    {
      who: { de: "Abschluss aus einem Drittland ohne frühere Anerkennung im EWR", en: "Third-country degree without earlier recognition in the EEA", ar: "شهادة من دولة خارج المنطقة الأوروبية بدون اعتراف سابق في أوروبا" },
      route: {
        de: "Nostrifizierung an einer österreichischen Medizinischen Universität. Dafür brauchen Sie zuerst die Bestätigung des Erfordernisses der Nostrifizierung von der Ärztekammer. Das ist der Weg dieser Seite.",
        en: "Nostrification at an Austrian medical university. You first need the Medical Chamber's confirmation that nostrification is required. This is the route this page explains.",
        ar: "المعادلة في إحدى الجامعات الطبية النمساوية. تحتاج أولًا إلى تأكيد الغرفة الطبية بأن المعادلة مطلوبة. هذا هو الطريق اللي تشرحه الصفحة دي.",
      },
      source: S.antrag,
    },
    {
      who: { de: "Unklarer Fall", en: "Unclear case", ar: "حالة غير واضحة" },
      route: {
        de: "Fragen Sie die Österreichische Ärztekammer oder die Studienabteilung der Universität, bei der Sie den Antrag stellen würden.",
        en: "Ask the Austrian Medical Chamber or the study office of the university where you would apply.",
        ar: "اسأل الغرفة الطبية النمساوية أو شؤون الدراسة في الجامعة اللي هتقدم فيها.",
      },
      source: S.aerztekammer,
    },
  ] as HubBranch[],

  stepsHeading: { de: "Die acht Schritte der Nostrifizierung", en: "The eight steps of nostrification", ar: "خطوات المعادلة الثماني" } as L3,
  steps: [
    {
      title: { de: "1. Weg prüfen", en: "1. Check your route", ar: "1. تأكد من طريقك" },
      text: {
        de: "Klären Sie anhand der Tabelle oben, ob für Ihren Abschluss die Nostrifizierung der richtige Weg ist.",
        en: "Use the table above to check that nostrification is the right route for your degree.",
        ar: "استخدم الجدول أعلاه لتتأكد أن المعادلة هي الطريق المناسب لشهادتك.",
      },
      source: S.aerztekammer,
    },
    {
      title: { de: "2. Nur eine Universität", en: "2. One university only", ar: "2. جامعة واحدة فقط" },
      text: {
        de: "Derselbe Antrag für dasselbe Studium darf nicht gleichzeitig oder nach der Zurückziehung an einer anderen Universität eingebracht werden.",
        en: "The same application for the same degree may not be filed at another university at the same time or after a withdrawal.",
        ar: "لا يجوز تقديم نفس الطلب لنفس الدراسة في جامعة أخرى في نفس الوقت أو بعد سحبه.",
      },
      source: S.antrag,
    },
    {
      title: { de: "3. Bestätigung der Ärztekammer", en: "3. Confirmation from the Medical Chamber", ar: "3. تأكيد الغرفة الطبية" },
      text: {
        de: "Für die Humanmedizin brauchen Sie die Bestätigung des Erfordernisses der Nostrifizierung von der Österreichischen Ärztekammer, nicht älter als ein Jahr bei der Vorlage.",
        en: "For human medicine you need the Austrian Medical Chamber's confirmation that nostrification is required, not older than one year when you submit it.",
        ar: "للطب البشري تحتاج تأكيد الغرفة الطبية النمساوية بأن المعادلة مطلوبة، على ألا يزيد عمره عن سنة عند التقديم.",
      },
      source: S.antrag,
    },
    {
      title: { de: "4. Vollständige Unterlagen", en: "4. Complete documents", ar: "4. مستندات كاملة" },
      text: {
        de: "Originale oder gerichtlich bzw. notariell beglaubigte Kopien jeweils samt einer weiteren Kopie, mit Apostille oder voller diplomatischer Beglaubigung. Ein Scan per E-Mail reicht nicht. Dokumente, die weder auf Deutsch noch auf Englisch sind, brauchen eine Übersetzung durch eine in Österreich gerichtlich beeidigte Person.",
        en: "Originals or court or notary certified copies plus a copy, with an apostille or full diplomatic legalisation. A scan by e-mail is not enough. Documents that are neither in German nor in English need a translation by a court-sworn translator in Austria.",
        ar: "أصول المستندات أو نسخ موثقة من المحكمة أو كاتب العدل مع نسخة إضافية، مع أبوستيل أو تصديق دبلوماسي كامل. النسخة الممسوحة ضوئيًا بالإيميل لا تكفي. المستندات التي ليست بالألمانية أو الإنجليزية تحتاج ترجمة من مترجم محلف في النمسا.",
      },
      source: S.antrag,
    },
    {
      title: { de: "5. Nostrifizierungstaxe", en: "5. Nostrification fee", ar: "5. رسوم المعادلة" },
      text: {
        de: "Die Taxe der MedUni Wien beträgt EUR 150. Sie wird im Voraus bezahlt und verfällt, wenn der Antrag abgewiesen oder zurückgezogen wird.",
        en: "MedUni Vienna's fee is EUR 150. It is paid in advance and forfeited if the application is rejected or withdrawn.",
        ar: "رسوم ميد يوني فيينا 150 يورو. تُدفع مقدمًا وتضيع إذا رُفض الطلب أو سُحب.",
      },
      source: S.antrag,
    },
    {
      title: { de: "6. Ermittlungsverfahren und Stichprobentest", en: "6. Investigation and Stichprobentest", ar: "6. التحقق واختبار العينة" },
      text: {
        de: "Die Universität prüft, ob Ihr Studium dem österreichischen Diplomstudium Humanmedizin (UN202) gleichwertig ist. Ein Stichprobentest ist dabei ein zulässiges Beweismittel.",
        en: "The university checks whether your degree is equivalent to the Austrian Diplomstudium Humanmedizin (UN202). A Stichprobentest is a permitted piece of evidence.",
        ar: "الجامعة تتحقق من أن دراستك معادلة للدبلوم النمساوي في الطب البشري (UN202). واختبار العينة وسيلة إثبات مسموح بها.",
      },
      source: S.ermittlung,
    },
    {
      title: { de: "7. Bescheid und Bedingungen", en: "7. Bescheid and conditions", ar: "7. القرار والشروط" },
      text: {
        de: "Der Bescheid schreibt Prüfungen oder Studienleistungen vor und setzt eine Frist. Erst wenn sie innerhalb der Frist erfüllt sind, wird der Abschluss anerkannt und die Nostrifizierung auf Ihrem Zeugnis vermerkt.",
        en: "The Bescheid prescribes exams or coursework and sets a deadline. Only when they are completed within the deadline is the degree recognised and the nostrification noted on your certificate.",
        ar: "القرار يحدد امتحانات أو أعمالًا دراسية ومهلة زمنية. فقط عند استيفائها خلال المهلة يُعترف بالشهادة ويُسجَّل ذلك على شهادتك.",
      },
      source: S.ermittlung,
    },
    {
      title: { de: "8. Ärzteliste getrennt", en: "8. Ärzteliste separately", ar: "8. قائمة الأطباء بشكل منفصل" },
      text: {
        de: "Die Eintragung in die Ärzteliste ist ein eigener Antrag, bevor Sie in Österreich ärztlich tätig werden. Strafregisterauskunft, Bescheinigung über die berufsrechtliche Unbescholtenheit und ärztliches Zeugnis dürfen bei der Anmeldung nicht älter als drei Monate sein.",
        en: "Entry in the Ärzteliste is a separate application before you start practising in Austria. The criminal record extract, the certificate of professional integrity and the medical certificate must not be older than three months at registration.",
        ar: "القيد في قائمة الأطباء طلب منفصل قبل أن تبدأ العمل كطبيب في النمسا. صحيفة السوابق وشهادة حسن السلوك المهني والشهادة الطبية يجب ألا يزيد عمرها عن ثلاثة أشهر وقت التسجيل.",
      },
      source: S.aerztekammer,
    },
  ] as HubStep[],

  stpHeading: { de: "Der Stichprobentest in einem Block", en: "The Stichprobentest in one block", ar: "اختبار العينة في فقرة واحدة" } as L3,
  stpFacts: [
    {
      text: {
        de: "Der Stichprobentest ist keine Prüfung im Sinne des Universitätsgesetzes. Sie können ihn nur einmal ablegen, eine Wiederholung ist nicht möglich, und Sie müssen grundsätzlich zum nächstmöglichen Termin antreten.",
        en: "The Stichprobentest is not an exam within the meaning of the Universities Act. You can take it only once, a repeat is not possible, and as a rule you must sit it at the next possible date.",
        ar: "اختبار العينة ليس امتحانًا بالمعنى الوارد في قانون الجامعات. يمكنك أداؤه مرة واحدة فقط ولا يمكن إعادته، ومن حيث المبدأ عليك الحضور في أقرب موعد ممكن.",
      },
      source: S.ermittlung,
    },
    {
      text: {
        de: "Fächer: Innere Medizin, Chirurgie und Kinderheilkunde je 30 Fragen; Neurologie, Gynäkologie, Dermatologie und Notfallmedizin je 25 Fragen; HNO, Psychiatrie und Augenheilkunde je 20 Fragen. Ein Fach gilt ab 60 Prozent richtiger Antworten als bestanden.",
        en: "Subjects: internal medicine, surgery and paediatrics 30 questions each; neurology, gynaecology, dermatology and emergency medicine 25 each; ENT, psychiatry and ophthalmology 20 each. A subject counts as passed at 60 percent correct answers.",
        ar: "المواد: الباطنة والجراحة والأطفال 30 سؤالًا لكل مادة؛ الأعصاب والنساء والجلدية وطب الطوارئ 25 سؤالًا لكل مادة؛ الأنف والأذن والحنجرة والنفسية والعيون 20 سؤالًا لكل مادة. تُحسب المادة ناجحة عند 60 بالمئة إجابات صحيحة.",
      },
      source: S.merkblatt,
    },
    {
      text: {
        de: "Sechs oder mehr bestandene Fächer: Der Bescheid schreibt Prüfungen für die nicht bestandenen Fächer vor, allenfalls auch eine wissenschaftliche Arbeit. Bei fünf oder weniger: Prüfungen des Regelstudiums, allenfalls auch eine wissenschaftliche Arbeit, sofern die grundsätzliche Vergleichbarkeit gegeben ist.",
        en: "Six or more subjects passed: the Bescheid prescribes exams for the failed subjects, possibly also a scientific thesis. Five or fewer: exams of the regular curriculum, possibly also a thesis, if basic comparability exists.",
        ar: "ست مواد ناجحة أو أكثر: القرار يحدد امتحانات في المواد التي لم تنجح فيها، وربما بحثًا علميًا. خمس مواد أو أقل: امتحانات المنهج النظامي، وربما بحثًا علميًا، بشرط وجود تشابه أساسي في الدراسة.",
      },
      source: S.merkblatt,
    },
    {
      text: {
        de: "Für den Test sind ausreichende Deutschkenntnisse (mindestens C1) nötig. Unzureichende Deutschkenntnisse ändern das Ergebnis nicht. Sprachwörterbücher sind erlaubt, medizinische Wörterbücher und elektronische Hilfsmittel nicht.",
        en: "The test requires sufficient German (at least C1). Insufficient German does not change the result. Language dictionaries are allowed, medical dictionaries and electronic aids are not.",
        ar: "الاختبار يتطلب لغة ألمانية كافية (C1 على الأقل). ضعف اللغة لا يغير النتيجة. القواميس اللغوية مسموحة، أما القواميس الطبية والأجهزة الإلكترونية فغير مسموحة.",
      },
      source: S.merkblatt,
    },
  ] as HubFact[],
  alwaysHeading: { de: "Immer vorgeschrieben", en: "Always imposed", ar: "مفروضة دائمًا" } as L3,
  always: {
    text: {
      de: "Unabhängig vom Ergebnis des Stichprobentests schreibt der Bescheid immer Prüfungen aus Rezeptierkunde (Pharmakologie) und Gerichtlicher Medizin vor.",
      en: "Whatever the Stichprobentest result, the Bescheid always imposes exams in Rezeptierkunde (pharmacology) and forensic medicine (Gerichtliche Medizin).",
      ar: "مهما كانت نتيجة اختبار العينة، فالقرار يفرض دائمًا امتحانات في Rezeptierkunde (الصيدلة الإكلينيكية) والطب الشرعي (Gerichtliche Medizin).",
    },
    source: S.merkblatt,
  } as HubFact,
  datesHeading: { de: "Termine des Stichprobentests", en: "Stichprobentest dates", ar: "مواعيد اختبار العينة" } as L3,
  datesNote: {
    de: "Maßgeblich sind die Angaben der Universität. Die Fristen unterscheiden sich je nach Herausgeber (Einreichungsfrist des Antrags laut MedUni Wien, Anmeldefrist laut MedUni Innsbruck); ob und welche für Sie gilt, sagt die Universität, bei der Sie den Antrag gestellt haben.",
    en: "The university's statements are binding. Deadlines differ by publisher (application filing deadline per MedUni Vienna, registration deadline per MedUni Innsbruck); which one applies to you is for the university where you filed to say.",
    ar: "المعتمد هو ما تعلنه الجامعة. المهل تختلف حسب الجهة الناشرة (مهلة تقديم الطلب حسب ميد يوني فيينا، ومهلة التسجيل حسب ميد يوني إنسبروك)، والجامعة اللي قدمت فيها هي اللي تحدد أيهما ينطبق عليك.",
  } as L3,
  datesNone: { de: "Termine: siehe Prüfungskalender", en: "Dates: see the exam calendar", ar: "المواعيد: راجع تقويم الامتحانات" } as L3,
  datesCalendar: { de: "Zum Prüfungskalender", en: "Open the exam calendar", ar: "افتح تقويم الامتحانات" } as L3,
  deadlineFiling: { de: "Einreichungsfrist", en: "Filing deadline", ar: "مهلة تقديم الطلب" } as L3,
  deadlineRegistration: { de: "Anmeldefrist", en: "Registration deadline", ar: "مهلة التسجيل" } as L3,
  sittingWord: { de: "Stichprobentest", en: "Stichprobentest", ar: "اختبار العينة" } as L3,

  contrastHeading: { de: "Deutschland ist ein anderes Verfahren", en: "Germany is a different procedure", ar: "ألمانيا إجراء مختلف" } as L3,
  contrastHead: {
    de: ["", "Österreich: Nostrifizierung", "Deutschland: Kenntnisprüfung"],
    en: ["", "Austria: nostrification", "Germany: Kenntnisprüfung"],
    ar: ["", "النمسا: معادلة الشهادة", "ألمانيا: Kenntnisprüfung"],
  } as Record<HubLang, string[]>,
  contrastRows: [
    {
      label: { de: "Was wird geprüft", en: "What is tested", ar: "ما الذي يُختبر" },
      at: {
        de: "Gleichwertigkeit Ihres Studiums mit dem Diplomstudium Humanmedizin (UN202); dafür kann ein Stichprobentest dienen, danach folgen individuell vorgeschriebene Ergänzungsprüfungen.",
        en: "Equivalence of your degree with the Diplomstudium Humanmedizin (UN202); a Stichprobentest may serve as evidence, followed by individually imposed supplementary exams.",
        ar: "تعادل دراستك مع دبلوم الطب البشري النمساوي (UN202)؛ وقد يُستخدم اختبار العينة كدليل، ثم تأتي امتحانات تكميلية تُفرض على كل متقدم.",
      },
      de: {
        de: "Eine mündlich-praktische Prüfung mit patientenbezogener Vorbereitung (Anamnese, Untersuchung, schriftlicher Bericht) in Innerer Medizin und Chirurgie sowie weiteren Inhalten; 60 bis 90 Minuten je Person.",
        en: "An oral-practical exam with a patient-based preparation (history, examination, written report) in internal medicine and surgery plus further content; 60 to 90 minutes per candidate.",
        ar: "امتحان شفهي عملي مع تحضير على مريض (أخذ التاريخ المرضي والفحص وتقرير كتابي) في الباطنة والجراحة ومحتويات أخرى؛ من 60 إلى 90 دقيقة لكل متقدم.",
      },
    },
    {
      label: { de: "Wer entscheidet", en: "Who decides", ar: "من يقرر" },
      at: {
        de: "Die Medizinische Universität, bei der Sie den Antrag gestellt haben, per Bescheid.",
        en: "The medical university where you filed the application, by Bescheid.",
        ar: "الجامعة الطبية التي قدمت فيها الطلب، بقرار رسمي (Bescheid).",
      },
      de: {
        de: "Eine staatlich bestellte Prüfungskommission; sie wird mindestens zweimal jährlich angeboten und kann zweimal wiederholt werden.",
        en: "A state-appointed examination commission; it is offered at least twice a year and can be repeated twice.",
        ar: "لجنة امتحان تعينها الدولة؛ تُعقد مرتين في السنة على الأقل ويمكن إعادتها مرتين.",
      },
    },
    {
      label: { de: "Sprache", en: "Language", ar: "اللغة" },
      at: {
        de: "Für den Stichprobentest brauchen Sie ausreichende Deutschkenntnisse (mindestens C1); die Ergänzungsprüfungen finden auf Deutsch statt.",
        en: "The Stichprobentest requires sufficient German (at least C1); the supplementary exams are taken in German.",
        ar: "اختبار العينة يتطلب ألمانية كافية (C1 على الأقل)؛ والامتحانات التكميلية بالألمانية.",
      },
      de: {
        de: "In deutscher Sprache.",
        en: "In German.",
        ar: "بالألمانية.",
      },
    },
  ],
  contrastLink: { de: "Der amtliche Text zur Kenntnisprüfung in Deutschland (§ 37 ApprO)", en: "The official German text on the Kenntnisprüfung in Germany (section 37 ApprO)", ar: "النص الرسمي الألماني للـ Kenntnisprüfung في ألمانيا (المادة 37 من ApprO)" } as L3,
  contrastSource: S.gesetz,

  linksHeading: { de: "Offizielle Quellen", en: "Official sources", ar: "المصادر الرسمية" } as L3,
  links: [
    { key: "nostri", label: { de: "MedUni Wien: Nostrifizierung", en: "MedUni Vienna: nostrification", ar: "ميد يوني فيينا: المعادلة" } },
    { key: "antrag", label: { de: "MedUni Wien: Antragstellung", en: "MedUni Vienna: application", ar: "ميد يوني فيينا: تقديم الطلب" } },
    { key: "ermittlung", label: { de: "MedUni Wien: Ermittlungsverfahren", en: "MedUni Vienna: investigation procedure", ar: "ميد يوني فيينا: إجراءات التحقق" } },
    { key: "merkblatt", label: { de: "MedUni Wien: Merkblatt Humanmedizin (PDF)", en: "MedUni Vienna: Merkblatt for human medicine (PDF)", ar: "ميد يوني فيينا: نشرة الطب البشري (PDF)" } },
    { key: "pruefungen", label: { de: "MedUni Wien: Prüfungen (SIP und Ergänzungsprüfungen)", en: "MedUni Vienna: exams (SIP and supplementary exams)", ar: "ميد يوني فيينا: الامتحانات (SIP والتكميلية)" } },
    { key: "graz", label: { de: "MedUni Graz: Nostrifizierung", en: "MedUni Graz: nostrification", ar: "ميد يوني غراتس: المعادلة" } },
    { key: "imed", label: { de: "MedUni Innsbruck: Termine Stichprobentest 2027 (PDF)", en: "MedUni Innsbruck: Stichprobentest dates 2027 (PDF)", ar: "ميد يوني إنسبروك: مواعيد اختبار العينة 2027 (PDF)" } },
    { key: "aerztekammer", label: { de: "Österreichische Ärztekammer: ärztliche Tätigkeit in Österreich", en: "Austrian Medical Chamber: practising in Austria", ar: "الغرفة الطبية النمساوية: العمل كطبيب في النمسا" } },
  ] as { key: HubSourceKey; label: L3 }[],

  fitHeading: { de: "Wo MedPrüf hilft", en: "Where MedPrüf fits", ar: "أين يفيد MedPrüf" } as L3,
  fit: {
    de: "MedPrüf ist eine Übungsplattform, keine Behörde und keine Rechtsberatung. Wenn Ihr Verfahren SIP4a und SIP5a an der MedUni Wien umfasst, können Sie dafür mit kuratierten Übungsfragen üben. Für den Stichprobentest gibt es eine eigene Fragenbank mit kuratierten Übungsfragen, keine offiziellen oder erinnerten Prüfungsfragen, und für die Pharmakologie eine weitere. Eine kostenlose Probe steht zur Verfügung.",
    en: "MedPrüf is a practice platform, not an authority and not legal advice. If your procedure includes SIP4a and SIP5a at MedUni Vienna, you can practise for them with curated practice questions. There is a separate question bank for the Stichprobentest with curated practice questions, not official or recalled exam items, and another for pharmacology. A free sample is available.",
    ar: "MedPrüf منصة تدريب، وليست جهة رسمية ولا استشارة قانونية. إذا كانت إجراءاتك تشمل SIP4a وSIP5a في ميد يوني فيينا، فتقدر تتدرب عليها بأسئلة تدريب منتقاة. وهناك بنك أسئلة منفصل لاختبار العينة بأسئلة تدريب منتقاة، وليست أسئلة رسمية أو مسترجعة من الامتحان، وآخر للصيدلة. تتوفر نسخة تجريبية مجانية.",
  } as L3,
  fitWien: { de: "SIP4a und SIP5a an der MedUni Wien üben", en: "Practise SIP4a and SIP5a at MedUni Vienna", ar: "تدرّب على SIP4a وSIP5a في ميد يوني فيينا" } as L3,
  fitStp: { de: "Zur Stichprobentest-Fragenbank", en: "Stichprobentest question bank", ar: "بنك أسئلة اختبار العينة" } as L3,
  fitPrice: { de: "Preise: siehe /pricing", en: "Prices: see /pricing", ar: "الأسعار: راجع /pricing" } as L3,

  guidesHeading: { de: "Weiterlesen: die Ratgeber", en: "Further reading: the guides", ar: "للاستزادة: الأدلة" } as L3,

  faqHeading: { de: "Häufige Fragen", en: "Frequently asked questions", ar: "أسئلة شائعة" } as L3,
  faq: [
    {
      q: { de: "Gibt es in Österreich eine Kenntnisprüfung wie in Deutschland?", en: "Is there a Kenntnisprüfung in Austria like the one in Germany?", ar: "هل يوجد في النمسا Kenntnisprüfung مثل ألمانيا؟" },
      a: {
        de: "Nein, nicht in dieser Form. Österreich erkennt ein Medizinstudium von außerhalb des EWR über die Nostrifizierung an einer Medizinischen Universität an: Dabei kann ein Stichprobentest Beweismittel sein, und der Bescheid schreibt danach individuelle Ergänzungsprüfungen vor. Die Kenntnisprüfung nach § 37 der deutschen Approbationsordnung ist eine mündlich-praktische Staatsprüfung in Deutschland und ein getrenntes Verfahren.",
        en: "No, not in that form. Austria recognises a medical degree from outside the EEA through nostrification at a medical university: a Stichprobentest may serve as evidence, and the Bescheid then prescribes individual supplementary exams. The Kenntnisprüfung under section 37 of the German licensing regulation is an oral-practical state exam in Germany and a separate procedure.",
        ar: "لا، ليس بهذا الشكل. النمسا تعترف بشهادة الطب من خارج المنطقة الأوروبية عن طريق المعادلة في جامعة طبية: ممكن يكون اختبار العينة دليلًا، وبعده يحدد القرار امتحانات تكميلية فردية. أما Kenntnisprüfung حسب المادة 37 من لائحة الترخيص الألمانية فهي امتحان حكومي شفهي عملي في ألمانيا وإجراء منفصل.",
      },
      source: S.ermittlung,
    },
    {
      q: { de: "Welcher Weg gilt für mich?", en: "Which route applies to me?", ar: "أي طريق ينطبق عليّ؟" },
      a: {
        de: "Das hängt von Ihrem Abschluss ab. Die Österreichische Ärztekammer führt drei getrennte Anträge: Anerkennung einer EWR-Berufsqualifikation (automatisch), Anerkennung einer EWR-Berufsqualifikation (nicht automatisch) und Anerkennung eines Drittlanddiploms. Wer einen Drittlandabschluss ohne frühere Anerkennung im EWR hat, braucht die Nostrifizierung an einer Medizinischen Universität. Im Zweifel fragen Sie die Ärztekammer.",
        en: "That depends on your degree. The Austrian Medical Chamber lists three separate applications: recognition of an EEA professional qualification (automatic), recognition of an EEA professional qualification (non-automatic) and recognition of a third-country diploma. If you hold a third-country degree without earlier recognition in the EEA, you need nostrification at a medical university. If in doubt, ask the Medical Chamber.",
        ar: "هذا يتوقف على شهادتك. الغرفة الطبية النمساوية تعرض ثلاثة طلبات منفصلة: الاعتراف بمؤهل مهني أوروبي (تلقائي)، الاعتراف بمؤهل مهني أوروبي (غير تلقائي)، والاعتراف بدبلوم من دولة ثالثة. من لديه شهادة من دولة خارج أوروبا بدون اعتراف سابق في أوروبا يحتاج المعادلة في جامعة طبية. وعند الشك اسأل الغرفة الطبية.",
      },
      source: S.aerztekammer,
    },
    {
      q: { de: "Was ist der Stichprobentest und kann ich dabei durchfallen?", en: "What is the Stichprobentest and can I fail it?", ar: "ما هو اختبار العينة وهل يمكن ألا أنجح فيه؟" },
      a: {
        de: "Der Stichprobentest ist ein zulässiges Beweismittel im Ermittlungsverfahren und keine Prüfung im Sinne des Universitätsgesetzes. Er hat zehn Fächer mit unterschiedlicher Fragenzahl, ein Fach gilt ab 60 Prozent als bestanden. Ein Durchfallen im üblichen Sinn gibt es nicht: Je nachdem, wie viele Fächer bestanden sind (sechs oder mehr oder fünf oder weniger), schreibt der Bescheid unterschiedlich viele Ergänzungsprüfungen vor. Sie können nur einmal teilnehmen.",
        en: "The Stichprobentest is a permitted piece of evidence in the investigation procedure and not an exam within the meaning of the Universities Act. It has ten subjects with different numbers of questions, and a subject counts as passed at 60 percent. There is no failing in the usual sense: depending on how many subjects you pass (six or more or five or fewer), the Bescheid prescribes a different number of supplementary exams. You can take it only once.",
        ar: "اختبار العينة وسيلة إثبات مسموح بها في إجراءات التحقق وليس امتحانًا بالمعنى الوارد في قانون الجامعات. فيه عشر مواد بأعداد أسئلة مختلفة، وتُحسب المادة ناجحة عند 60 بالمئة. لا يوجد رسوب بالمعنى المعتاد: حسب عدد المواد الناجحة (ست أو أكثر، أو خمس فأقل) يفرض القرار عددًا مختلفًا من الامتحانات التكميلية. وتستطيع أداءه مرة واحدة فقط.",
      },
      source: S.merkblatt,
    },
    {
      q: { de: "Welche Prüfungen sind immer vorgeschrieben?", en: "Which exams are always imposed?", ar: "ما الامتحانات المفروضة دائمًا؟" },
      a: {
        de: "Rezeptierkunde (Pharmakologie) und Gerichtliche Medizin, unabhängig vom Ergebnis des Stichprobentests.",
        en: "Rezeptierkunde (pharmacology) and forensic medicine (Gerichtliche Medizin), whatever the Stichprobentest result.",
        ar: "Rezeptierkunde (الصيدلة الإكلينيكية) والطب الشرعي (Gerichtliche Medizin)، مهما كانت نتيجة اختبار العينة.",
      },
      source: S.merkblatt,
    },
    {
      q: { de: "Muss ich Deutsch auf C1 nachweisen und wie alt darf der Nachweis sein?", en: "Do I need to prove German at C1 and how old may the proof be?", ar: "هل يجب إثبات اللغة الألمانية بمستوى C1 وما أقصى عمر للإثبات؟" },
      a: {
        de: "Laut Merkblatt der MedUni Wien ja: mindestens C1, nicht älter als drei Jahre ab dem Datum der Prüfung. Als Beispiele nennt das Merkblatt ÖSD C1, Goethe C1, telc C1 (auch Hochschule und Beruf) und den ÖIF-Test C1. Die Ergänzungsprüfungen finden auf Deutsch statt.",
        en: "According to the MedUni Vienna Merkblatt, yes: at least C1, not older than three years from the date of the exam. The Merkblatt names ÖSD C1, Goethe C1, telc C1 (also Hochschule and Beruf) and the ÖIF test C1 as examples. The supplementary exams are taken in German.",
        ar: "حسب نشرة ميد يوني فيينا نعم: مستوى C1 على الأقل، وبشرط ألا يزيد عمر الشهادة عن ثلاث سنوات من تاريخ الامتحان. وتذكر النشرة كأمثلة ÖSD C1 وGoethe C1 وtelc C1 (بما فيها Hochschule وBeruf) واختبار ÖIF بمستوى C1. والامتحانات التكميلية تُؤدى بالألمانية.",
      },
      source: S.merkblatt,
    },
    {
      q: { de: "Kann ich den Antrag an mehreren Universitäten stellen?", en: "Can I file the application at several universities?", ar: "هل يمكنني تقديم الطلب في عدة جامعات؟" },
      a: {
        de: "Nein. Derselbe Nostrifizierungsantrag für dasselbe Studium darf nicht gleichzeitig oder nach der Zurückziehung an einer anderen Universität eingebracht werden.",
        en: "No. The same nostrification application for the same degree may not be filed at another university at the same time or after a withdrawal.",
        ar: "لا. لا يجوز تقديم نفس طلب المعادلة لنفس الدراسة في جامعة أخرى في نفس الوقت أو بعد سحبه.",
      },
      source: S.antrag,
    },
    {
      q: { de: "Reicht die Nostrifizierung für die Berufsausübung?", en: "Is nostrification enough to practise?", ar: "هل تكفي المعادلة لممارسة المهنة؟" },
      a: {
        de: "Nein. Laut Merkblatt der MedUni Wien verleiht die Nostrifizierung für sich genommen noch keine ärztliche Berufsberechtigung in Österreich. Die Eintragung in die Ärzteliste ist ein eigener Antrag bei der Österreichischen Ärztekammer.",
        en: "No. According to the MedUni Vienna Merkblatt, nostrification on its own does not yet confer the right to practise medicine in Austria. Entry in the Ärzteliste is a separate application to the Austrian Medical Chamber.",
        ar: "لا. حسب نشرة ميد يوني فيينا، المعادلة وحدها لا تمنح بعد حق ممارسة الطب في النمسا. والقيد في قائمة الأطباء طلب منفصل لدى الغرفة الطبية النمساوية.",
      },
      source: S.merkblatt,
    },
    {
      q: { de: "Wo finde ich die aktuellen Termine?", en: "Where do I find the current dates?", ar: "أين أجد المواعيد الحالية؟" },
      a: {
        de: "Die Termine des Stichprobentests stehen oben auf dieser Seite und im Prüfungskalender, jeweils mit Herausgeber und Lesedatum. Maßgeblich sind die Angaben der Universität, bei der Sie den Antrag gestellt haben.",
        en: "The Stichprobentest dates are shown on this page above and in the exam calendar, each with its publisher and read date. The statements of the university where you filed your application are binding.",
        ar: "مواعيد اختبار العينة معروضة أعلى هذه الصفحة وفي تقويم الامتحانات، كل موعد مع الجهة الناشرة وتاريخ القراءة. والمعتمد هو ما تعلنه الجامعة التي قدمت فيها الطلب.",
      },
      source: S.imed,
    },
  ] as HubFaq[],

  stamp: { de: "Stand", en: "As of", ar: "بتاريخ" } as L3,
  sourceWord: { de: "Quelle", en: "Source", ar: "المصدر" } as L3,
  footerNote: {
    de: "Alle Angaben wurden an den genannten Quellen gelesen. Wenn sich eine Angabe geändert hat, gilt die Quelle.",
    en: "Every statement was read at the sources named. If something has changed, the source prevails.",
    ar: "كل المعلومات قُرئت من المصادر المذكورة. وإذا تغير شيء فالمعتمد هو المصدر.",
  } as L3,
  langLabel: { de: "Sprache", en: "Language", ar: "اللغة" } as L3,
};

/** The one "Überblick" link on each guide (DE and EN guides only). */
export const HUB_OVERVIEW_LINK = {
  de: "Überblick: Kenntnisprüfung Österreich",
  en: "Overview: Kenntnisprüfung in Austria",
} as const;

export const HUB_LANG_NAMES: L3 = { de: "DE", en: "EN", ar: "AR" };

/** The guides the hub links to (the five named in the spec plus the cost post). */
export const HUB_GUIDE_SLUGS = [
  "nostrifizierung-medizin-wien-ablauf-schritte",
  "nostrifizierung-dauer-kosten-ueberblick",
  "sip-stichprobentest-kenntnispruefung-unterschied",
  "aerzteliste-berufsberechtigung-nach-nostrifizierung",
  "deutsch-c1-zertifikat-nostrifizierung-wie-alt",
] as const;

/** Whether the Arabic version is shown (own flag, default off until the Review Desk has passed it). */
export const hubArabicEnabled = (env: Record<string, string | undefined> = process.env) =>
  env.KP_OESTERREICH_AR_ENABLED === "true";
