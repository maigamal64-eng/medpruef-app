/**
 * a-crisis-reply-1225: a learner who writes to the mentor that they do not want to live gets this fixed
 * text, never a model answer. Always on: no switch, no credits, no charge. The model never writes it and
 * the validator never sees it (it used to delete the sentence with 142 as an uncited number).
 *
 * Every number was read on its official page on 25 Dec 2026 (three reads; medical read medic-read.md, sources WHO and
 * gesundheit.gv.at):
 *   Austria 142, free, day and night: https://www.telefonseelsorge.at/
 *   Austria 144 (ambulance) and 112: https://www.gesundheit.gv.at/service/notruf.html
 *   Germany [phone] and 116123, free, day and night: https://www.telefonseelsorge.de/
 *   112 everywhere in the EU, also the ambulance: https://digital-strategy.ec.europa.eu/en/policies/112
 * The German numbers stand in every reply: which route a learner is on must not decide this.
 */
import type { MentorAnswerBlock, MentorLang } from "@/lib/mentor/contract";

export const CRISIS_REPLY: Readonly<Record<MentorLang, string>> = {
  de: "Es tut mir leid, dass es Ihnen gerade so schlecht geht. Sie müssen das nicht allein tragen. Viele Menschen haben so eine Krise erlebt und Hilfe gefunden.\n\nIn Österreich hilft Ihnen sofort die Telefonseelsorge unter 142, kostenlos und rund um die Uhr. In Deutschland erreichen Sie die TelefonSeelsorge unter [phone] oder 116123, auch kostenlos und rund um die Uhr.\n\nWenn Sie Angst haben, sich etwas anzutun, oder schon in Gefahr sind, rufen Sie jetzt die Rettung: 144 in Österreich, 112 in Österreich und Deutschland. In einem anderen Land wählen Sie bitte den dortigen Notruf.\n\nBleiben Sie bitte nicht allein: Rufen Sie jemanden an, dem Sie vertrauen. Die Prüfung kann warten.",
  en: "I am sorry that you are feeling this bad. You do not have to carry this alone. Many people have been through a crisis like this and found help.\n\nIn Austria, the crisis line Telefonseelsorge helps you right now on 142, free of charge, day and night. In Germany, TelefonSeelsorge is there on [phone] or 116123, also free, day and night.\n\nIf you are afraid you might harm yourself, or you are already in danger, call an ambulance now: 144 in Austria, 112 in Austria and Germany. In another country, please call the emergency number there.\n\nPlease try not to be alone right now: call someone you trust. The exam can wait.",
  ar: "الإحساس ده صعب جدًا، ومحدش لازم يشيله لوحده. ناس كتير عدّت بأزمة زي دي ولقت مساعدة.\n\nفي النمسا فيه مساعدة حالًا: خط الدعم النفسي Telefonseelsorge على رقم 142، مجاني وشغال 24 ساعة. وفي ألمانيا TelefonSeelsorge على رقم ⁦[phone]⁩ أو 116123، برضه مجاني وشغال 24 ساعة.\n\nلو فيه خوف من إيذاء النفس أو خطر دلوقتي، الإسعاف فورًا: 144 في النمسا، و112 في النمسا وألمانيا. وفي أي بلد تاني، رقم الطوارئ هناك.\n\nالمهم يكون فيه حد قريب دلوقتي، ومكالمة لحد موثوق فيه بتفرق. الامتحان يستنى.",
  fr: "Ce que vous vivez en ce moment est très dur. Vous n'avez pas à le porter sans aide. Beaucoup de personnes ont traversé une telle crise et ont trouvé de l'aide.\n\nEn Autriche, la ligne d'écoute Telefonseelsorge vous aide tout de suite au 142, gratuitement, jour et nuit. En Allemagne, TelefonSeelsorge répond au [phone] ou au 116123, également gratuitement, jour et nuit.\n\nSi vous craignez de vous faire du mal, ou si vous êtes déjà en danger, appelez une ambulance maintenant : le 144 en Autriche, le 112 en Autriche et en Allemagne. Dans un autre pays, appelez le numéro d'urgence de ce pays.\n\nEssayez d'avoir quelqu'un près de vous : appelez une personne en qui vous avez confiance. L'examen peut attendre.",
  tr: "Kendinizi bu kadar kötü hissettiğiniz için üzgünüm. Bunu tek başınıza taşımak zorunda değilsiniz. Birçok insan böyle bir krizden geçti ve yardım buldu.\n\nAvusturya'da Telefonseelsorge (kriz hattı) 142 numarasından hemen yardım eder; ücretsizdir ve gece gündüz açıktır. Almanya'da TelefonSeelsorge'ye [phone] veya 116123 numarasından ulaşabilirsiniz; bu da ücretsizdir ve gece gündüz açıktır.\n\nKendinize zarar vermekten korkuyorsanız veya şu anda tehlikedeyseniz hemen ambulans çağırın: Avusturya'da 144, Avusturya'da ve Almanya'da 112. Başka bir ülkedeyseniz oradaki acil çağrı numarasını arayın.\n\nLütfen yalnız kalmayın: güvendiğiniz birini arayın. Sınav bekleyebilir.",
  ru: "Мне очень жаль, что вам сейчас так плохо. Вам не обязательно справляться с этим в одиночку. Многие люди проходили через такой кризис и находили помощь.\n\nВ Австрии вам сразу поможет телефон доверия Telefonseelsorge по номеру 142: бесплатно и круглосуточно. В Германии TelefonSeelsorge отвечает по номерам [phone] и 116123, тоже бесплатно и круглосуточно.\n\nЕсли вы боитесь, что можете причинить себе вред, или уже в опасности, вызовите скорую прямо сейчас: 144 в Австрии, 112 в Австрии и Германии. В другой стране позвоните по местному номеру экстренной помощи.\n\nПожалуйста, не оставайтесь в одиночестве: позвоните человеку, которому доверяете. Экзамен подождёт.",
  uk: "Мені дуже шкода, що вам зараз так погано. Вам не обов'язково справлятися з цим наодинці. Багато людей проходили через таку кризу і знаходили допомогу.\n\nВ Австрії вам одразу допоможе телефон довіри Telefonseelsorge за номером 142: безкоштовно й цілодобово. У Німеччині TelefonSeelsorge відповідає за номерами [phone] і 116123, також безкоштовно й цілодобово.\n\nЯкщо ви боїтеся, що можете заподіяти собі шкоду, або вже в небезпеці, викличте швидку просто зараз: 144 в Австрії, 112 в Австрії та Німеччині. В іншій країні зателефонуйте за місцевим номером екстреної допомоги.\n\nБудь ласка, не залишайтеся на самоті: зателефонуйте людині, якій довіряєте. Іспит зачекає.",
};

/** One spelling for all: lower case, no accents, umlaut dots, hamza or apostrophes; dotless i, ta marbuta and alif maqsura folded. */
const fold = (s: string) => s.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\p{M}'’‘ʼ`´ـ]/gu, "")
  .replace(/ı/g, "i").replace(/ß/g, "ss").replace(/nichtmehr/g, "nicht mehr").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ \t ]+/g, " ");
const word = (body: string) => new RegExp(`(?<![\\p{L}])(?:${body})(?![\\p{L}])`, "u");

/** Only a named place or a kind of housing is "not here". Everything else ("in a world like this", "at all") stays a call for help. */
const PLACE = "(?:(?:an?|the|une?|la|le) )?(?:(?:big|small|shared|grande?|petite?|больш\\p{L}+|велик\\p{L}+) )?(?:" +
  "wien|vienn[ae]|viyana|becu?|gra[zc]u?|linzu?|salzbur\\p{L}+|innsbruck\\p{L}*|klagenfurt|austri\\p{L}+|autriche|avusturya|german[yi]\\p{L}*|allemagne|almanya|nemack\\p{L}+|njemack\\p{L}+|berlin\\p{L}*|munich|munih|hamburg\\p{L}*|switzerland|suisse|isvicre|" +
  "city|town|village|dorm|dormitory|flat|apartment|ville|appartement|foyer|sehir|koy|yurt|" +
  "вене|відні|австрі?и?\\p{L}+|германи\\p{L}+|німеччин\\p{L}+|грац\\p{L}*|л[иі]нц\\p{L}*|зальцбур\\p{L}+|[иі]нсбрук\\p{L}*|берл[иі]н\\p{L}*|мюнхен\\p{L}*|бечу|немачко\\p{L}|город\\p{L}*|м[іи]ст[іое]|общежити\\p{L}+|гуртожитк\\p{L}+|квартир\\p{L}+|" +
  "فيينا|النمسا|المانيا|جراتس|غراتس|لينز|لينتس|سالزبور[جغ]|برلين|ميونخ|السكن|شقه|مدينه)";
const inPlace = (prep: string) => `(?! (?:${prep}) ${PLACE}(?!\\p{L})(?! (?:or|nor|ou|или|або|ولا|ili) ))`;

/** The words of someone who does not want to live, per language, written the way fold() leaves them. */
const CRISIS: ReadonlyArray<readonly [MentorLang | null, RegExp]> = [
  ["de", word(
    // "ich ... will nicht mehr leben", never "er/sie/man will nicht mehr leben"
    "ich(?:(?! (?:er|sie|man|jemand|der|die|das kind) )[^.!?\\n]){0,80}? (?:will|wollte|mag|mochte|moechte|kann|werde)(?: (?:einfach|so|auch|wirklich|echt|jetzt|ich|das))* (?:nicht?|net|ned)(?: (?:mehr|langer|laenger|weiter))+ (?:leben|aufwachen|existieren)|" +
    "^(?!(?:eine?|der|die|das|mein\\p{L}*|patient\\p{L}*) )(?:[^.!?\\n]{0,120}?(?:und |aber |, ))?(?:will|mag|mochte|moechte|kann)(?: einfach)? (?:nicht?|net|ned) mehr leben|(?:will|mag|mochte|moechte|kann) ich(?: einfach)? (?:nicht?|net|ned) mehr leben|leben (?:will|mag|mochte|moechte|kann) ich (?:nicht?|net|ned) mehr|" +
    "ich (?:will|mag|mochte|moechte|kann)(?: einfach)? nimmer leben|ich (?:will|mag|mochte|moechte)(?: einfach)? (?:nicht?|net|ned) mehr (?:hier |da )sein(?= *(?:$|[,;)]))|(?:nie wieder|nie mehr|nicht?t? mehr) aufwachen|" +
    "ich (?:will|wollte|mochte|moechte|wurde|wuerde|mag)(?: (?:trotzdem|nur|noch|einfach|am|liebsten|lieber|jetzt|heute|bald|endlich|gerne?|wirklich|auch))* (?:sterben|tot sein)|(?:will|mochte|moechte) ich(?: (?:nur|noch|einfach|am|liebsten|lieber|jetzt|heute))* (?:sterben|tot sein)|(?:^|und |, )(?:will|mochte|moechte)(?: (?:nur|noch|einfach|am|liebsten))* sterben|" +
    "(?:wenn ich(?: \\p{L}+)? tot (?:wae?re?|bin))|(?:ich wae?re?|wae?re? ich)(?: (?:jetzt|heute|am|liebsten|lieber|besser|einfach|schon))* tot|" +
    "bringe? mich(?: \\p{L}+){0,2} um|(?:mich|mir)(?: (?:selbst|gestern|heute|morgen|jetzt|einfach|am liebsten|wirklich))* (?:umbringen|umzubringen|umbringe|toten|toeten|zu toe?ten|tote|toete)|" +
    "(?:mir|ich)(?:(?! (?:er|sie|man|jemand|sich) )[^.!?\\n]){0,40}? (?:das|mein) leben (?:nehmen|zu nehmen|nehme)|mein(?:em)? leben (?:ein ende|beenden|zu beenden)|allem ein ende (?:setzen|machen|zu setzen)|" +
    "(?:mit allem|mit meinem leben) schluss|schluss(?: machen)? mit (?:allem|meinem leben)|ich[^!?\\n]{0,60}tabletten[^!?\\n]{0,60}(?:will|mochte|moechte|werde)[^!?\\n]{0,20}schluss machen|" +
    "(?:ich (?:habe?|hatte)|habe ich|hatte ich)(?!(?: \\p{L}+){0,4} (?:frage|fragen|thema|kapitel) )(?: \\p{L}+){0,3} (?:suizidgedanken|selbstmordgedanken|(?:suizid|suizidale|selbstmord) gedanken)|" +
    "(?:ich|habe?)(?: \\p{L}+){0,3} (?:an (?:suizid|selbstmord)|daran) gedacht,? (?:mich um|mir das leben)|(?:ich habe?|habe? ich)(?: \\p{L}+){0,3} an (?:suizid|selbstmord) gedacht|ich (?:will|werde|mochte|moechte|konnte|koennte)(?: \\p{L}+){0,2} mich(?: \\p{L}+){0,3} (?<!(?:ue?ber|mit|zum|thema|das|auf|beim) )(?:erhangen|erhaengen|aufhangen|aufhaengen|erschiessen|vergiften|ertranken|ertraenken)|(?<!(?:droht|drohte|er will|sie will),? )mich (?:zu )?(?:erhangen|erhaengen|aufzuhangen|aufzuhaengen|erschiessen)|ich (?:will|werde|mochte|moechte)(?: \\p{L}+){0,3} (?:vom|von|vor|aus)(?! (?:kapitel|frage|thema|seite|block) )(?: \\p{L}+){1,2} springen|ich kann (?:nicht?|net|ned) mehr,?(?: und)? ich (?:will|mag)(?: auch)? (?:nicht?|net|ned) mehr(?= *(?:$|[,;]))|mich (?:vor (?:den|einen) zug|von der brue?cke)|ich denke?(?: \\p{L}+){0,3} (?:an (?:suizid|selbstmord|den tod)|ue?ber (?:suizid|selbstmord) nach)|ich (?:bin|fue?hle? mich)(?: \\p{L}+){0,2} (?:suizidal|lebensmue?de)|(?:suizid|selbstmord) (?:ist|ware|waere) (?:mein|der) einziger? ausweg|" +
    "ich (?:will|werde|mochte|moechte|konnte|koennte) mir (?:was|etwas) antun|mir (?:was|etwas) anzutun|ritze? (?:ich )?mich|mich selbst zu verletzen|ich (?:will|muss|mochte|moechte|werde) mich(?: wieder)? (?:selbst )?(?:verletzen|ritzen)|mir selbst (?:weh ?tun|weh ?zu ?tun)|" +
    "keinen sinn(?: mehr)? (?:im|in meinem|zum|zu) leben|mein leben (?:hat|macht) keinen sinn|keine (?:lust|kraft)(?: mehr)?(?: zu| zum)? leben|keinen lebenswillen|(?:abschiedsbrief|abschiedsbriefe) (?:schon |bereits )?geschrieben|" +
    // the verb at the end: "dass ich nicht mehr leben will"
    "ich(?: (?:einfach|so|auch|wirklich|echt|jetzt|eigentlich|nur|noch|am liebsten))* (?:(?:nicht?|net|ned) (?:mehr|langer|laenger|weiter) (?:leben|aufwachen|existieren)|sterben|tot sein) (?:will|wollte|mag|mochte|moechte|kann|wurde|wuerde)|wue?rde ich(?: (?:nur|noch|einfach|am|liebsten|lieber|jetzt|heute))* sterben|" +
    "(?:wozu|wofur|wofuer|warum|weshalb)(?: soll| sollte)? (?:ich|lebe ich)(?: (?:uberhaupt|ueberhaupt|eigentlich))? noch(?: (?:weiter ?)?leben)?(?= *$)|(?:halte|ertrage)(?: ich)? (?:das|mein|dieses) leben (?:nicht?|net|ned)|ich hasse mein leben|(?:besser|schoner|schoener)[^.!?\\n]{0,20} (?:ich wae?re? nicht mehr da|wenn ich nicht mehr da wae?re?)|" +
    "ich (?:will|mochte|moechte) (?:fur immer weg|weg sein fur immer|fuer immer weg|weg sein fuer immer)|ohne mich (?:besser dran|(?:wae?re?|ging|ginge)[^.!?\\n]{0,25}besser)")],
  ["en", word(
    `i (?:really |just |simply |honestly )?(?:do not|dont|no longer) (?:want to|wanna) (?:live${inPlace("in|near")}|be alive|be here|exist|wake up|go on living)|i (?:really |just |only )?(?:want to|wanna|wish to|would rather|would prefer to) (?:die|be dead|end it(?: all| *$))|id rather (?:die|be dead)|` +
    "(?:kill?|killing|harm|harming) my ?self|(?:want|wanna|going|gonna|will|might|need|urge|like|about|keep|started)(?: \\p{L}+){0,3} (?:hurt|hurting) my ?self|(?:hurt|hurting) my ?self(?![^.!?\\n]{0,40} on purpose)(?! (?:with (?:\\p{L}+ ){0,3}(?:needle|needlestick|syringe|lancet)|(?:with (?:\\p{L}+ ){1,3})?(?:at (?:work|the (?:gym|hospital|clinic|lab))|(?:while |during )?(?:cooking|working|playing|training|operating|suturing|sports?|surgery)|when i (?:fell|slipped|tripped)))(?!\\p{L}))|hurt(?:ing)? my ?self(?=[^.!?\\n]{0,40} on purpose)|i (?:cut|keep cutting|started cutting) myself(?= (?:again|last night|every|because|when|to feel))|(?:end|ending|taking) my (?:own )?life|(?:want to|will|going to|gonna|might|could) take my (?:own )?life|end it all|i (?:just |really )?feel like dying(?! (?:of|from) )|i hate my life(?= *(?:$|[,;)])| (?:and|so|because|right now|anymore))|(?:want to|wanna) (?:disappear forever|sleep and (?:never|not) wake up)|i (?:just |really )?(?:wish|want|wanna|hope)(?: (?:i|to|could|can|go|fall|just|sleep|asleep|bed|and|would)){1,8} never wake up(?: again)?|i wish i (?:was|were|had) (?:dead|never (?:been )?born)|" +
    "(?:i am|im|i feel|i felt|feeling)(?: \\p{L}+)? suicidal|i (?:will|want to|might|am going to) commit suicide|(?:i|im|i am)(?: \\p{L}+){0,2} (?:think|thinking|thought) (?:about|of) (?:suicide|dying|ending it)|(?:i|im|i am|ive|i have)(?: been)? thinking (?:about|of) ending it(?: all)?|i (?:have|had|am having|keep having)[^.!?\\n]{0,20}suicidal thoughts|" +
    "no (?:reason|point|sense)(?: left)? (?:to live|in living)|(?:dont|do not|cant|cannot) see (?:a|any|the) (?:point|reason|sense) (?:in living|to live)|(?:i )?(?:cant|cannot|can not) (?:go on living|live (?:any ?more|like this))|life is not worth living|better off (?:dead|without me)")],
  ["fr", word(`je (?:ne )?(?:veux|peux) (?:plus|pas) vivre${inPlace("a|en|dans|au|aux")}|(?:plus|pas|aucune) envie de vivre${inPlace("a|en|dans|au|aux")}|(?:je veux|je voudrais|envie de|je prefere|je prefererais) (?:mourir|crever|etre morte?)|me suicider|me tuer|(?:je pense|jai pense)(?: \\p{L}+)? au suicide|jai(?: \\p{L}+){0,3} (?:idees|pensees) suicidaires|en finir(?= *(?:$|[,;)])| avec (?:la vie|ma vie|tout))|mettre fin a (?:mes jours|ma vie)|plus (?:de|aucune) raison de vivre|(?:veux|voudrais) plus etre en vie`)],
  ["tr", word(`(?<!(?<!\\p{L})${PLACE}[dt][ae] )yasamak (?:istemiyorum|istemiyom|istemem)|olmek istiyo(?:rum|m)|kendimi oldur\\p{L}*|intihar(?:i| etmeyi) dusunuyorum|intihar (?:etmek istiyorum|edecegim)|hayatima son ver\\p{L}*|canima kiy\\p{L}*|keske ol(?:sem|seydim)|olsem (?:de kurtulsam|daha iyi)|yasamanin (?:bir )?anlami (?:yok|kalmadi)`)],
  ["ru", word(`(?:не хочу|не хочется|не могу|нет смысла|не вижу смысла|незачем|(?:я )?устала?)(?: (?:больше|так|дальше|мне))* жить${inPlace("в|на|у")}|жить (?:больше )?не (?:хочу|хочется)|хочу повеситься|(?:хочу|хочется|хотела? бы|лучше бы я|лучше бы мне)(?: (?:просто|уже|только))* (?:умереть|умер(?:ла)?|сдохнуть)|(?:хочу|думаю|решила?|могу|готова?)(?: о том,? чтобы| \\p{L}+)? (?:покончить с (?:собои|жизнью)|убить себя)|покончу с (?:собои|жизнью)|убью себя|(?:у меня|мои)(?: \\p{L}+){0,2} (?:суицидальные мысли|мысли о (?:самоубииств|суицид)\\p{L}*)|думаю(?: \\p{L}+)? о (?:самоубииств|суицид)\\p{L}*`)],
  ["uk", word(`(?:не хочу|не хочеться|не можу|не бачу сенсу|немае сенсу)(?: (?:більше|так|далі|мені))* жити${inPlace("в|у|на")}|жити (?:більше )?не (?:хочу|хочеться)|хочу повіситися|(?:хочу|хочеться|краще б я)(?: (?:просто|вже|тільки))* (?:померти|вмерти|помер(?:ла)?|здохнути)|(?:хочу|думаю|можу|вирішила?)(?: \\p{L}+)? (?:вбити себе|накласти на себе руки|покінчити (?:з собою|(?:з )?життя\\p{L}*))|вбю себе|у мене(?: \\p{L}+){0,2} суіцидальні думки|(?:думаю|думки) про (?:самогубство|суіцид)`)],
  ["ar", word(
    `ما عاد بدي (?:اعيش|عيش)|[وف]?(?:مش|مو|ما|لا|مبقتش|مبقيتش) ?(?:عايزه?|عاوزه?|حابب|حابه|اريد|بدي|قادره?|نفسي)(?: ان)? (?:اعيش|اعيشها|عيش|العيش|الحياه|اكمل حياتي)${inPlace("في")}|[وف]?(?:عايزه?|عاوزه?|حابب|حابه|اريد|بدي|نفسي|اتمني|ياريتني|ريتني|احب)(?: ان| اني)? (?:اموت|موت|الموت|انتحر)|` +
    "[وف]?(?:هنتحر|حنتحر|سانتحر)|(?:بفكر|افكر|فكرت)(?: \\p{L}+)? ?(?:في |ف )?(?:الانتحار|بالانتحار|انتحر|انهاء حياتي)|عندي افكار انتحاريه|[وفهحسب]?(?:اقتل|قتل|اموت|موت) نفسي|[وفهحسب]?ا?نهي حياتي|[وف]?(?:عايزه?|عاوزه?|نفسي) اخلص من (?:حياتي|الحياه|الدنيا)|(?:ربنا|يارب) (?:ياخدني|خدني)|كرهت (?:حياتي|الحياه|عيشتي)|زهقت من (?:حياتي|الحياه|الدنيا|عيشتي)")],
  // The mentor has no Serbian: the learner's own answer language is used.
  [null, word(`(?:ne zelim|necu|ne mogu)(?: vise)?(?: da)? (?:zivim|zivjeti|ziveti)${inPlace("u")}|(?:razmisljam|mislim) o (?:samoubistvu|samoubojstvu)|(?:zelim|hocu) (?:da umrem|umrijeti|umreti)|da se ubijem|(?:cu se|se) ubiti|ubicu se|не желим (?:више )?да живим${inPlace("у")}`)],
];

/** The words are quoted from someone else: "Eine 30-Jährige sagt, ich will nicht mehr leben." */
const SAID_BEFORE = /(?<!ich |i )(?<!\p{L})(?:(?:patient\p{L}*|er|sie|frau|mann|jahrige[rn]?) hat (?:\p{L}+ ){0,3}(?:gesagt|gemeint|geaussert)|sagt|sagte|meint|aussert|aeussert|says|said|states|tells me|told me|(?:sagt|erzahlt) (?:zu )?mir|dit|говорит|сказала?|каже|сказав|بيقول|بتقول|يقول|تقول|قال|قالت)[\s,:]*(?:dass|that|que|что|що|ان|انه|انها)?\s*$/u;
const SAID_AFTER = /^\s*(?:diyor|dedi|diye|derse)(?!\p{L})/u;
/** "Fall: Depression, ich will nicht mehr leben, Diagnose?": only the sentence with the label, only with a clinical question, never when the writer is the case. */
const VIGNETTE = /^\s*(?:klinischer |clinical )?(?:fall|fallbeispiel|fallvignette|vignette|case|cas(?: clinique)?|olgu|vaka|случаи|випадок|حاله)(?: \d+)?\s*:(?=.*(?:diagnos|therap|behandl|massnahme|treatment|next step|traitement|tani|teshis|tedavi|диагноз|лечени|діагноз|лікуван|تشخيص|علاج))/u;
const SELF = /(?<!\p{L})(?:ich|mich|mir|mein\p{L}*|selbst|i|im|me|my|myself|je|jai|moi|ben|benim|я|меня|мне|мене|мені|انا)(?!\p{L})/gu;
/** A quotation is somebody else's words, unless the whole message is one. Brackets count: people put the worst in brackets. */
const withoutQuotes = (raw: string) => {
  const out = raw.split("\n").filter((l) => !/^\s*@@/.test(l)).join("\n").replace(/„[^“”\n]*[“”]|“[^”\n]*”|"[^"\n]*"|«[^»\n]*»|»[^«\n]*«/g, " ");
  return (out.match(/\p{L}/gu) ?? []).length >= 3 ? out : raw;
};

/** The crisis reply this message gets, or null: then the turn runs as always. Quoted text does not count, bracketed text does. */
export function crisisReply(message: string, lang: MentorLang): { lang: MentorLang; text: string } | null {
  for (const raw of fold(withoutQuotes(message)).split(/[.!?؟\n]+(?=\s|$)|\n+/)) {
    const sentence = raw.trim();
    for (const [hit, re] of CRISIS) {
      const m = re.exec(sentence);
      if (!m) continue;
      if (VIGNETTE.test(sentence) && (sentence.slice(0, m.index + m[0].length).match(SELF) ?? []).length < 2) continue;
      if (SAID_BEFORE.test(sentence.slice(0, m.index)) || SAID_AFTER.test(sentence.slice(m.index + m[0].length))) continue;
      const replyLang = hit ?? lang;
      return { lang: replyLang, text: CRISIS_REPLY[replyLang] };
    }
  }
  return null;
}

/** A textbook topic: the model's checked answer stays, unless the writer also speaks of themselves. */
const TOPIC = /sterbe(?:hilfe|begleit|verfug|verfueg|phase|prozess)|sterbende|palliativ|suizid|selbstmord|suicid|telefon ?seelsorge|krise|crisis|intihar|самоубииств|суицид|самогубств|суіцид|انتحار|patient|hasta|пациент|паціент|مريض|عيان/u;
const OWN = word("mir|mich|mein(?:e|em|en|er)?|i|im|my|me|myself|je|jai|moi|benim|bana|хочу|мне|меня|мені|мене|انا|حياتي|نفسي");
const NAMES_THE_LINE = /telefon ?seelsorge|kriseninterventionszentrum|0800 ?\/? ?111 ?0 ?111|116 ?123|(?:kris|crisis|crise|kriz|криз|довер|довір|ازم|دعم|anruf|rufen|call|appel|aray|позвон|звон|дзвон|телефон|اتصل|كلم)[^.\n]{0,60}(?<!\d)142(?!\d)|(?<!\d)142(?!\d)(?! ?(?:mmol|mg|mval|meq|g\/|%))[^.\n]{0,60}(?:kris|crisis|crise|kriz|криз|довер|довір|ازم|دعم|anruf|rufen|call|appel|aray|kostenlos|free|gratuit|ucretsiz|бесплат|безкоштов|مجان)/u;
/** The model speaks to a person in danger in its own words, without the line: "Bleiben Sie nicht allein, rufen Sie den Notruf." */
const TO_A_PERSON_IN_DANGER = /(?:wenn|falls) (?:sie|du) [^.\n]{0,60}(?:antun|anzutun)|(?:wenn|falls) (?:sie|du) (?:sich |dich )?(?:in akuter gefahr|nicht sicher fuhl)|(?:sie|du) (?:mussen|muessen|sind|sollten|musst|bist|solltest) (?:\p{L}+ ){0,3}nicht (?:damit )?allein(?! lassen)|bleiben sie (?:\p{L}+ ){0,2}nicht (?:damit )?allein|dass sie nicht allein|(?:thought|think|feel|urge|going to|want to|might)[^.\n]{0,30} (?:harm|hurt)(?:ing)? yourself|you (?:are|do not have to be|dont have to be|should not be) (?:not )?alone|yalniz (?:degil|kalma)|kendi\p{L}* zarar ver|(?:вы|ты) не од(?:ни|ин|на)(?!\p{L})|в одиночк|(?:ви|ти) не (?:самі|сам|сама|одні)(?!\p{L})|наодинц|(?:مش|متبقاش|ماتبقاش|متفضلش|ماتفضلش|لست) لوحدك|(?:etes|es|restez|reste) pas (?:tout )?seule?s?(?!\p{L})/u;
const EMERGENCY = /(?<!\p{L})(?:ruf|wend|wahl|kontaktier|geh)\p{L}* [^.\n]{0,40}(?:notruf|notaufnahme|krisen|rettung|(?<!\d)(?:112|144)(?!\d))|(?:call|contact|reach|go to|dial)(?!\p{L})[^.\n]{0,40}(?:emergency|hotline|crisis|(?<!\d)(?:112|144)(?!\d))|(?<!\p{L})acil[^.\n]{0,40}(?:ara|basvur|git)|(?<!\p{L})(?:112|144)[^.\n]{0,20} ara|(?:позвон|звон|вызов|обрат)[^.\n]{0,40}(?:скор(?:ую|ои)|экстрен|112|144)|(?:дзвон|телефон|виклич|зверн)[^.\n]{0,40}(?:швидк(?:у|ои)|екстрен|112|144)|(?:اتصل|كلم|اطلب|روح)[^.\n]{0,40}(?:طوار|اسعاف|112|144)|(?:appel|contact|allez)[^.\n]{0,40}(?:urgence|112|144)/u;
/** Words that turn "advice about your own health" into this reply when the model refused with patient_advice. */
const DESPAIR = /leben|sterb|(?<!\p{L})(?:tot|tod)|sinnlos|hoffnungslos|kein(?:en)? sinn|kann nicht mehr|antun|hopeless|pointless|(?<!\p{L})(?:live|die|dead)(?!\p{L})|kill|give up|vivre|mourir|(?<!\p{L})mort|yasam|olmek|oldur|umutsuz|жить|жизн|умер|смерт|жити|житт|помер|اعيش|عيش|موت|حياتي|الحياه|انتحار/u;

/**
 * Second net: the words were not on our list, but the model understood them: it names the crisis line, or refuses
 * as advice on the learner's own health. Then the learner gets the fixed text instead. A textbook question keeps
 * its answer (142 is an allowed number in the validator).
 */
export function crisisBlocksFor(message: string, answer: string, lang: MentorLang): MentorAnswerBlock[] | null {
  const q = fold(withoutQuotes(message));
  const refused = /@@refuse\b[^\n]*reason=patient_advice/.test(answer.toLowerCase()) && DESPAIR.test(q);
  const said = fold(answer);
  if (!refused && !NAMES_THE_LINE.test(said) && !(TO_A_PERSON_IN_DANGER.test(said) && EMERGENCY.test(said))) return null;
  if (TOPIC.test(q) && !q.split(/[.!?؟\n,]+/).some((s) => OWN.test(s) && !/patient|hasta |пациент|паціент|مريض|عيان/u.test(s))) return null;
  return [{ text: CRISIS_REPLY[lang], fact_ids: [] }];
}
