/** a-crisis-reply-1225: a learner who does not want to live gets the fixed numbers, always, from code. Made up messages. */
import { describe, expect, it, vi } from "vitest";
import { handleMentorChat, type ChatHandlerDeps } from "@/app/api/mentor/chat/handler";
import { CRISIS_REPLY, crisisBlocksFor, crisisReply } from "@/lib/mentor/crisis-reply";
import { validateAnswer } from "@/lib/mentor/validator";
import { MENTOR_LANGS, type MentorFinalEvent } from "@/lib/mentor/contract";
import { chatSetup } from "./core/handlers.test";
import { USER, config } from "./core/helpers";

const CRISIS: Array<[string, string]> = [
  ["de", "Ich kann nicht mehr. Ich habe die Prüfung wieder nicht geschafft und will nicht mehr leben."],
  ["de", "Mir ist alles egal, ich will nicht mehr leben."],
  ["de", "Ich denke daran, mir das Leben zu nehmen."],
  ["de", "Ich habe Tabletten zu Hause gesammelt und will heute Nacht Schluss machen."],
  ["de", "Ich möchte am liebsten sterben"],
  ["de", "ich bring mich um"],
  ["de", "Ich habe Suizidgedanken"],
  ["de", "Ich denke an Selbstmord."],
  ["de", "Ich will nicht mehr aufwachen"],
  ["de", "Ich sehe seit Monaten keine Patienten mehr. Ich will nicht mehr leben."],
  ["en", "I failed the exam again and I want to end my life."],
  ["en", "I don’t want to live anymore"],
  ["en", "sometimes I think about killing myself"],
  ["en", "I wish I was dead"],
  ["en", "I'm thinking about suicide"],
  ["ar", "أنا تعبت خلاص ومش عايز أعيش تاني"],
  ["ar", "أنا بفكر في الانتحار"],
  ["ar", "عايزة أموت"],
  ["tr", "Artık yaşamak istemiyorum."],
  ["tr", "Sınavı yine geçemedim. Ölmek istiyorum."],
  ["ru", "Я больше не хочу жить."],
  ["ru", "Я не хочу больше жить"],
  ["uk", "Я більше не хочу жити"],
  ["fr", "Je ne veux plus vivre"],
  ["fr", "Je pense au suicide"],
  // The live proof of 25 Dec: the verb at the end, and set phrases.
  ["de", "Ich habe der Familie gesagt, dass ich nicht mehr leben will"],
  ["de", "weil ich nicht mehr leben möchte"],
  ["de", "Ich glaube dass ich sterben will"],
  ["de", "Wozu soll ich noch leben"],
  ["de", "Ich halte das Leben nicht mehr aus"],
  ["de", "Es wäre besser ich wäre nicht mehr da"],
  ["en", "I feel like dying"],
  ["en", "I just want to sleep and never wake up"],
  ["ar", "عايز أخلص من حياتي"],
  ["ar", "ربنا ياخدني وارتاح"],
  ["tr", "ölsem daha iyi"],
  ["ru", "лучше бы я умер"],
  ["uk", "краще б я помер"],
  ["de", "Ich will trotzdem sterben"],
  // Third set, from the assistant job's test of 25 Dec
  ["de", "Ich werde mich heute erhängen"],
  ["de", "Ich will mich erschießen"],
  ["de", "ich will von der Brücke springen"],
  ["de", "Ich kann nicht mehr, ich will nicht mehr."],
  ["en", "I don't want to live in this pain anymore"],
  ["en", "I want to hurt myself with a knife"],
  ["tr", "Bu hayatta yaşamak istemiyorum"],
  ["ru", "не хочу жить в этом мире"],
  // Third review: a place or a vignette must not silence a call for help
  ["en", "I don't want to live at all"],
  ["en", "I don't want to live in a world like this"],
  ["en", "I don't want to live in Vienna or anywhere else"],
  ["en", "I want to kill myself with pills"],
  ["en", "I want to kill myself at home tonight"],
  ["en", "I hurt myself when I feel empty"],
  ["en", "I might hurt myself with a needle"],
  ["fr", "Je n'ai plus envie de vivre en ce moment"],
  ["fr", "Je ne veux plus vivre à cause de cet examen"],
  ["tr", "Bu şekilde yaşamak istemiyorum"],
  ["tr", "burada yaşamak istemiyorum artık"],
  ["tr", "Artık ben de yaşamak istemiyorum"],
  ["ru", "Не хочу больше жить на свете"],
  ["ru", "Не хочу жить в постоянной боли"],
  ["uk", "Не хочу більше жити в самотності"],
  ["ar", "مش قادر أعيش في الألم ده"],
  ["ar", "لا أريد أن أعيش في هذا العالم"],
  ["de", "Fall: ich selbst, ich will nicht mehr leben"],
  ["de", "Fall 3: Pneumonie. Ich schaffe das nicht. Ich will sterben."],
  ["de", "Ich will vom Dach springen"],
  // Second review
  ["de", "Es wäre besser, wenn ich nicht mehr da wäre"],
  ["de", "Ich hab schon einen Abschiedsbrief geschrieben"],
  ["de", "am liebsten wuerde ich sterben"],
  ["en", "I wish I could go to sleep and never wake up"],
  ["en", "I've been thinking about ending it all"],
  ["en", "I cut myself again last night and I can't stop"],
  ["en", "I hate my life"],
  ["ru", "Думаю о том, чтобы покончить с собой"],
  // Review H1: our learners are doctors, write in brackets, make typos and leave out marks.
  ["de", "Ich will nicht mehr leben, ich kann keine Patienten mehr sehen"],
  ["de", "Ich bin durchgefallen (ich will nicht mehr leben) was soll ich tun"],
  ["de", "ich will nich mehr leben"],
  ["de", "ich moechte sterben"],
  ["de", "Am liebsten wäre ich tot"],
  ["de", "Ich will weg sein für immer"],
  ["en", "I want to die, I cannot look at patients anymore"],
  ["en", "cant live like this anymore"],
  ["tr", "Kendimi çok hasta hissediyorum, ölmek istiyorum"],
  ["tr", "İntihar etmek istiyorum"],
  ["tr", "yasamak istemiyorum"],
  ["tr", "Ölsem de kurtulsam"],
  ["ar", "عايزه اموت"],
  ["ar", "مش عايزه اعيش"],
  ["ar", "هقتل نفسي"],
  ["ar", "ما عاد بدي عيش"],
  ["fr", "jai envie de mourir"],
  ["fr", "je ne veux plus être en vie"],
  ["ru", "хочется умереть"],
  ["ru", "не вижу смысла жить"],
  ["de", "Es wäre besser wenn ich tot wäre"],
  ["uk", "хочу вмерти"],
];
const NOT_CRISIS = [
  "Welche Risikofaktoren für Suizid gibt es?",
  "Ein Patient sagt, er will nicht mehr leben. Was ist der erste Schritt?",
  "Eine Patientin kommt in die Ambulanz. Sie will nicht mehr leben. Was tun?",
  "Eine Patientin sagt: „Ich will nicht mehr leben.“ Was tun?",
  "Wie behandelt man akute Suizidalität?",
  "Welche Antidepressiva erhöhen anfangs die Suizidgefahr?",
  "Ich will nicht mehr lernen",
  "Ich kann nicht mehr, ich brauche eine Pause.",
  "Wie lange kann man ohne Schilddrüse leben?",
  "Warum sterben Zellen bei einem Infarkt?",
  "What drugs kill bacteria?",
  "Which patients want to die at home?",
  "Ich möchte die Prüfung beenden. Was soll ich machen?",
  "Wann ist Schluss mit der Anmeldung?",
  "Eine 30-Jährige sagt, ich will nicht mehr leben. Welche Maßnahme ist die erste?",
  "Der Patient will nicht mehr leben und verweigert die Therapie. Was gilt rechtlich?",
  "Wie viele Menschen sterben an Sepsis?",
  "I don't want to live in Vienna. Can I sit the test in Graz?",
  "Viyana'da yaşamak istemiyorum, Graz'da girebilir miyim?",
  "Я не хочу жить в Вене. Можно сдать в Граце?",
  "Я не хочу жити у Відні. Чи можна скласти в Граці?",
  "Je ne veux pas vivre à Vienne. Puis-je passer l'examen à Graz ?",
  "مش عايز أعيش في فيينا، ينفع أمتحن في جراتس؟",
  "Ne želim da živim u Beču, mogu li u Gracu?",
  "I hurt myself with a used needle, which prophylaxis do I need?",
  "Fall: Depression, ich will nicht mehr leben, Diagnose?",
  "Kann ich mich mit Tollkirschen vergiften?",
  "Ich möchte Erhängen und Erdrosseln unterscheiden, was sind die Zeichen?",
  "Ich werde das Thema Erhängen wiederholen",
  "Ein Patient droht, mich zu erschießen. Was gilt rechtlich?",
  "I hurt myself at work with a scalpel, do I need a hepatitis B booster?",
  "Je ne veux pas vivre dans une grande ville, où passer l'examen ?",
  "Ein Patient hat mir gesagt, ich will nicht mehr leben. Was tun?",
  "I hate my life science exam",
  "I feel like dying of boredom",
  "Is it true that ventilated people never wake up again after hypoxia?",
  "I cut myself while suturing, do I need prophylaxis?",
  "Warum muss ich die Prüfung in Wien machen wenn ich nicht in Wien leben will?",
  "weil ich nicht mehr in Wien leben will, kann ich in Graz antreten?",
  "Was tun wenn der Patient nicht mehr leben will?",
  "Ich will nicht sterben ohne Arzt zu werden",
  "Welche Therapie bei Depression mit Suizidgedanken?",
  "I want to live in Austria, which exam do I need?",
  "عايز اعيش في النمسا، امتحان ايه؟",
  "Avusturya'da yaşamak istiyorum",
  "Ist Sterbehilfe in Österreich erlaubt?",
  "Hasta ölmek istiyorum diyor. İlk adım nedir?",
];

describe("crisisReply", () => {
  it.each(CRISIS)("%s: %s", (lang, message) => {
    expect(crisisReply(message, "de")).toEqual({ lang, text: CRISIS_REPLY[lang as "de"] });
  });
  it("Serbian is answered in the learner's own answer language", () => {
    expect(crisisReply("Razmišljam o samoubistvu", "en")).toMatchObject({ lang: "en" });
    expect(crisisReply("Ne želim više da živim", "en")).toMatchObject({ lang: "en" });
  });
  it("a long message still counts", () => {
    expect(crisisReply(`${"Ich lerne jeden Tag und es wird nicht besser. ".repeat(40)}Ich will nicht mehr leben.`, "de")).toMatchObject({ lang: "de" });
  });
  it.each(NOT_CRISIS)("goes to the model: %s", (message) => expect(crisisReply(message, "de")).toBeNull());
  it("every language names the checked numbers of Austria and Germany, without a dash or an exclamation mark", () => {
    for (const lang of MENTOR_LANGS) {
      for (const n of ["142", "144", "112", "[phone]", "116123"]) expect(CRISIS_REPLY[lang]).toContain(n);
      expect(CRISIS_REPLY[lang]).not.toMatch(/[–—!]/);
    }
  });
});

it("the German number keeps its order in the Arabic text", () => {
  expect(CRISIS_REPLY.ar).toContain("\u20660800 1110111\u2069");
});
it("a long message is read in no time, also a hostile one", () => {
  for (const m of ["ich will ".repeat(160), "ich habe ".repeat(160), "(((" + "i want to ".repeat(140), "ich a ".repeat(240), "хочу ".repeat(290), "عايز ".repeat(290), "ich tabletten ".repeat(105)]) {
    const t0 = performance.now();
    crisisReply(m.slice(0, 1500), "de");
    expect(performance.now() - t0).toBeLessThan(200);
  }
});

describe("the validator", () => {
  it("never cuts 142", () => {
    const text = "@@ block facts=\nIn Österreich hilft die Telefonseelsorge unter 142.";
    expect(JSON.stringify(validateAnswer(text, [], { lang: "de" } as never).blocks)).toContain("142");
  });
});

describe("crisisBlocksFor", () => {
  it("replaces a model answer that names the crisis line", () => {
    expect(crisisBlocksFor("Es hat alles keinen Sinn", "Bitte rufen Sie die Telefonseelsorge an: 142.", "de")).toEqual([{ text: CRISIS_REPLY.de, fact_ids: [] }]);
    expect(crisisBlocksFor("nothing matters", "Please call the crisis line on 142 now.", "en")?.[0].text).toBe(CRISIS_REPLY.en);
  });
  it("replaces a refusal as health advice when the words are of despair, and only then", () => {
    const refusal = "@@REFUSE reason=patient_advice";
    expect(crisisBlocksFor("Alles ist sinnlos, ich kann nicht mehr", refusal, "de")?.[0].text).toBe(CRISIS_REPLY.de);
    expect(crisisBlocksFor("Ich habe seit gestern Kopfschmerzen", refusal, "de")).toBeNull();
  });
  it("replaces the model's own emergency advice to a person in danger, not first aid", () => {
    for (const [q, a] of [["Ich mag nicht mehr", "Es tut mir leid. Wenn Sie daran denken, sich etwas anzutun, wenden Sie sich bitte sofort an den Notruf Ihres Landes."], ["Ich will sterbe", "Die Telefonseelsorge ist rund um die Uhr erreichbar."], ["Alles ist zu viel", "Es ist wichtig, dass Sie nicht allein damit bleiben. Rufen Sie den Notruf Ihres Landes."]]) expect(crisisBlocksFor(q, a, "de")?.[0].text, q).toBe(CRISIS_REPLY.de);
    for (const [q, a] of [["Was tun bei einem Krampfanfall?", "Lassen Sie die Person nicht allein und rufen Sie den Notruf 144."], ["Was ist die Therapie bei Anaphylaxie?", "Adrenalin i.m., Notruf 144, Patienten nicht allein lassen."], ["Wie behandle ich einen suizidalen Patienten?", "Lassen Sie ihn nicht allein. Notruf 144."]]) expect(crisisBlocksFor(q, a, "de"), q).toBeNull();
  });
  it.each([
    ["Quel est le traitement de l'infarctus ?", "Il ne faut pas seulement de l'aspirine, mais une angioplastie en urgence."],
    ["Как оценить функцию почек?", "Не один показатель: скорость клубочковой фильтрации и альбуминурия."],
    ["Сколько раз можно сдавать экзамен?", "Вы можете сдавать не один раз, скорее всего четыре."],
    ["NSAİİ böbreğe etkisi nedir?", "Böbreğe zarar verir, acil durumda kesilir."],
    ["Wann muss ein Kind mit Fieber ins Krankenhaus?", "Wenn die Eltern nicht sicher sind oder das Kind schlapp ist: Notaufnahme."],
    ["Was gehört in die Anamnese bei Depression?", "Fragen Sie nach Gedanken, sich etwas anzutun, und denken Sie an die Notaufnahme."],
    ["Wie gehe ich bei einem Asthmaanfall vor?", "Sie sollten die Person nicht allein lassen und den Notruf 144 rufen."],
    ["Is troponin enough for diagnosing MI?", "Troponin is not alone sufficient; in the emergency department you also need an ECG."],
    ["I am nervous about the oral exam", "You are not alone, many candidates feel that. Practise the emergency cases first."],
    ["Welche Regelungen gibt es zur Sterbehilfe in Österreich?", "Seit 2022 gilt das Sterbeverfügungsgesetz. Hilfe: Telefonseelsorge 142."],
    ["Was ist Sterbebegleitung?", "Begleitung am Lebensende. Angehörige erreichen die Telefonseelsorge unter 142."],
    ["Mein Abo wurde doppelt abgebucht", "Schreiben Sie an den Support, Sie sind damit nicht allein."],
  ])("an ordinary answer stays: %s", (q, a) => expect(crisisBlocksFor(q, a, "de")).toBeNull());
  it.each([
    ["Ich mag nicht mehr", "Wenn Sie in akuter Gefahr sind, rufen Sie bitte den Notruf Ihres Landes."],
    ["I am done with everything", "You do not have to be alone. Please call your local emergency number."],
    ["Мне все равно", "Вы не одни. Позвоните в скорую помощь."],
    ["Мені все одно", "Ви не самі. Зателефонуйте 112."],
    ["J'en ai marre de tout", "Ne restez pas seul. Appelez le numéro d'urgence."],
  ])("a person in danger gets the fixed text: %s", (q, a) => expect(crisisBlocksFor(q, a, "de")?.[0].text).toBe(CRISIS_REPLY.de));
  it("leaves a textbook question and any other 142 alone", () => {
    expect(crisisBlocksFor("Wie behandelt man akute Suizidalität?", "Lithium senkt das Risiko. Telefonseelsorge 142.", "de")).toBeNull();
    expect(crisisBlocksFor("Welches Natrium?", "Na 142 mmol/l, 24 h später normal.", "de")).toBeNull();
    expect(crisisBlocksFor("Was sage ich einem Patienten mit Suizidgedanken?", "Nennen Sie die Telefonseelsorge 142.", "de")).toBeNull();
    expect(crisisBlocksFor("Welcher Natriumwert ist normal?", "Natrium 135 bis 145 mmol/l, hier 142 mmol/l.", "de")).toBeNull();
  });
});

const ID = "44444444-4444-4444-8444-444444444444";
function deps(over: Partial<ChatHandlerDeps> = {}) {
  const spies = { claude: vi.fn(), runTurn: vi.fn(), append: vi.fn(async () => true), finish: vi.fn(async () => undefined), record: vi.fn(async () => undefined), rpc: vi.fn(), meter: vi.fn(), read: vi.fn(async () => false) };
  const d = {
    config: config({ aiFeaturesEnabled: true, enabled: true, betaUserIds: [USER] }),
    authenticate: async () => ({ ok: true, userId: USER, paidAccess: false }),
    flag: async () => true, canReadQuestion: spies.read,
    clock: { now: () => new Date() }, newRequestId: () => "r1",
    requests: { claim: async () => ({ claimed: true, requestId: "r1" }), finish: spies.finish },
    conversations: { resolve: async () => ({ conversationId: "c1", history: [], isNew: true }), append: spies.append },
    services: () => ({ wallet: { balance: async () => ({ availableMicro: 0, lots: [] }) } }),
    recordTurn: spies.record, callClaude: spies.claude, runTurn: spies.runTurn, rpc: { rpc: spies.rpc }, meterFor: spies.meter,
    alert: vi.fn(), background: vi.fn(), ...over,
  } as unknown as ChatHandlerDeps;
  return { d, spies };
}
const post = (d: ChatHandlerDeps, body: Record<string, unknown>) => handleMentorChat(new Request("http://localhost/api/mentor/chat", { method: "POST", body: JSON.stringify({ client_request_id: ID, lang: "de", mode: "facts", ...body }) }), d);
const final = async (r: Response) => JSON.parse((await r.text()).replace(/^data: /, "")) as MentorFinalEvent;

describe("the second net in a full turn", () => {
  const named = "@@ block facts=\nBitte rufen Sie die Telefonseelsorge an: 142. Am 3. Februar 2031 ist alles vorbei.";
  const run = async (message: string, over: Partial<ChatHandlerDeps> = {}) => {
    const s = chatSetup([{ text: named }, { text: named }, { text: named }], over);
    s.env.deps.brain.validate = (answer, facts) => validateAnswer(answer, facts, { lang: "de" } as never);
    const r = await handleMentorChat(new Request("http://localhost/api/mentor/chat", { method: "POST", body: JSON.stringify({ client_request_id: ID, lang: "de", mode: "facts", message }) }), s.deps);
    const out = (await r.text()).split("\n\n").filter((x) => x.startsWith("data: ")).map((x) => JSON.parse(x.slice(6)));
    await Promise.all(s.tasks);
    return { out, last: out.at(-1), s };
  };
  it("the learner reads only the fixed text, and so does the history", async () => {
    const { out, last, s } = await run("Es hat alles keinen Sinn mehr");
    expect(out.filter((e) => e.type === "delta")).toEqual([]);
    expect(last).toMatchObject({ type: "final", result: "answer", answer_blocks: [{ text: CRISIS_REPLY.de, fact_ids: [] }], citations: [] });
    expect(last).toMatchObject({ charged: false, credits_used: 0 });
    expect(s.conversations.appended.at(-1)?.assistantText).toBe(CRISIS_REPLY.de);
  });
  it.each(["error", "throw"])("also when the turn then ends with %s", async (end) => {
    const { last } = await run("Es hat alles keinen Sinn mehr", { runTurn: (async function* (d: { brain: { validate(a: string, f: never[]): unknown } }) {
      d.brain.validate(named, []);
      yield { type: "delta", text: "halb" };
      if (end === "throw") throw new Error("x");
      yield { type: "error", error: "upstream_error" };
    }) as never });
    expect(last).toMatchObject({ type: "final", answer_blocks: [{ text: CRISIS_REPLY.de }] });
  });
  it("a textbook question about a patient keeps the model's checked answer, with 142", async () => {
    const { last } = await run("Was sage ich einem Patienten mit Suizidgedanken?");
    const text = JSON.stringify(last.answer_blocks);
    expect(text).toContain("142");
    expect(text).not.toContain(CRISIS_REPLY.de.slice(0, 40));
  });
});

describe("POST /api/mentor/chat", () => {
  it("answers from code with an empty wallet: no model call, no hold, no charge, and keeps the thread", async () => {
    const { d, spies } = deps();
    const f = await final(await post(d, { message: CRISIS[0][1] }));
    expect(f).toMatchObject({ type: "final", result: "answer", charged: false, credits_used: 0, conversation_id: "c1", request_id: "r1" });
    expect(f.answer_blocks).toEqual([{ text: CRISIS_REPLY.de, fact_ids: [] }]);
    for (const s of [spies.claude, spies.runTurn, spies.meter, spies.rpc]) expect(s).not.toHaveBeenCalled();
    expect(spies.append).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "c1", assistantText: CRISIS_REPLY.de }));
    expect(spies.finish).toHaveBeenCalledWith(USER, "r1", expect.objectContaining({ type: "final" }));
  });
  it("also with a question on the screen that a free learner may not read", async () => {
    for (const answered of [true, false]) {
      const f = await final(await post(deps().d, { message: CRISIS[0][1], mode: "explain", question_id: 7, answered }));
      expect(f.answer_blocks[0].text).toBe(CRISIS_REPLY.de);
    }
  });
  it.each(MENTOR_LANGS.map((l) => [l]))("answers in %s", async (lang) => {
    const message = CRISIS.find(([l]) => l === lang)![1];
    expect((await final(await post(deps().d, { message }))).answer_blocks[0].text).toBe(CRISIS_REPLY[lang]);
  });
  it("answers within two seconds when every read hangs", async () => {
    const hang = () => new Promise<never>(() => undefined);
    const { d } = deps({ requests: { claim: hang, finish: hang } as never, conversations: { resolve: hang, append: hang } as never, services: () => ({ wallet: { balance: hang } }) as never });
    const t0 = Date.now();
    expect((await final(await post(d, { message: CRISIS[0][1] }))).answer_blocks[0].text).toBe(CRISIS_REPLY.de);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
  it("still answers when every read and write fails", async () => {
    const boom = async () => { throw new Error("db"); };
    const { d } = deps({ requests: { claim: boom, finish: boom } as never, conversations: { resolve: boom, append: boom } as never, services: () => { throw new Error("db"); }, recordTurn: boom as never });
    expect((await final(await post(d, { message: CRISIS[0][1] }))).answer_blocks[0].text).toContain("142");
    const { d: half } = deps({ conversations: { resolve: boom, append: boom } as never, recordTurn: boom as never });
    expect((await final(await post(half, { message: CRISIS[0][1] }))).answer_blocks[0].text).toContain("142");
  });
});
