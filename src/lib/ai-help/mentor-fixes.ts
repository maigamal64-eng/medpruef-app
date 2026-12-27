/**
 * assistant-1225 (switch `ai_answer_fixes`): answer faults of the mentor that need no change of its
 * frozen core (prompt/system.ts, tools/run.ts, validator.ts). Pure, no I/O. Two parts:
 *   1. the question whether a human answers gets a fixed reply. No model call, nothing charged;
 *   2. a topic answer states the fact and never talks about our rows; the no-match line says what is true.
 * Every right option of an answered card is named by tools/run.ts itself (a-mentor-cut-1228), with or without the switch.
 * Nothing here changes a turn before the learner has answered (part 1 gives no hint).
 * A person who does not want to live is not handled here: that reply has one owner, crisis-reply.ts of the mentor.
 */
import { V2_FIXED_NO_MATCH, WHO_REPLY } from "./mentor-fixes-copy";
import { conceptRefusalLine } from "@/lib/mentor/rulings-1017";
import type { MentorAnswerBlock, MentorLang } from "@/lib/mentor/contract";
import type { Brain, TurnContext } from "@/lib/mentor/seam";

const GREETING = "(?:hallo|hi|hey|servus|guten (?:tag|morgen|abend)|grüß gott|hello|good (?:morning|evening)|bonjour|salut|merhaba|selam|привет|здравствуйте|добрый день|привіт|вітаю|добрий день|مرحبا|أهلا|اهلا|السلام عليكم)";
/** Nothing but the question, a greeting allowed: from the first to the last character. */
const only = (body: string) => new RegExp(`^(?:${GREETING}[\\s,.!،]+)?(?:${body})[\\s?!.؟]*$`, "iu");
/** "a person", "a person or a bot": `thing` is what may be named, `or` the word between two of them. */
const oneOrTwo = (thing: string, or: string) => `${thing}(?:,? ${or} ${thing})?`;

// Without "computer": "Schreibe ich mit einem Computer?" asks how the exam is written.
const DE = "(?:eine?[mnr]? )?(?:echte[mnrs]? |richtige[mnrs]? |wirkliche[mnrs]? |lebende[mnrs]? )?(?:ki|k\\.i\\.|künstliche[nr]? intelligenz|(?:chat)?bot|roboter|mensch(?:en)?|person)";
const EN = "(?:an? |the )?(?:real |actual |live )?(?:ai|a\\.i\\.|artificial intelligence|(?:chat)?bot|robot|human(?: being)?|person)";
// "personne" only with its article or adjective: "je parle à personne" means "I have nobody to talk to".
const FR = "(?:(?:une? |l['’])?(?:vraie? )?(?:ia|intelligence artificielle|(?:chat)?bot|robot|machine|ordinateur|humaine?|être humain)|(?:une (?:vraie )?|vraie )personne(?: réelle)?)";
const TR = "(?:gerçek )?(?:bir )?(?:yapay zek[aâ]|bot|robot|makine|insan) m[ıiuü]s[ıiuü]n(?:[ıiuü]z)?";
const RU = "(?:живой |настоящий |реальный )?(?:бот|робот|человек|ии|искусственный интеллект|программа)";
const UK = "(?:жива |справжня |реальна )?(?:бот|робот|людина|ші|штучний інтелект|програма)";
const AR = "(?:روبوت|بوت|إنسان|انسان|بني آدم|بني ادم|شخص|ذكاء اصطناعي)(?: حقيقي)?";

/**
 * Only the bare question (review 3, finding 1): someone in need often asks first whether anybody is there. One more
 * sentence, before, after or in brackets, and the message goes on. The caller gives this line only to the first
 * message of a conversation: later, what was said before counts, and the model reads it (review 4, finding 3).
 */
const WHO: ReadonlyArray<readonly [MentorLang, RegExp]> = [
  ["de", only(`(?:bist du|sind sie|(?:spreche|schreibe|rede|chatte) ich|(?:antwortet|schreibt)(?: mir)?)(?: (?:hier|gerade|jetzt|eigentlich|wirklich|nur|denn))*(?: mit)? ${oneOrTwo(DE, "oder(?: doch| nur)?")}`)],
  ["en", only(`(?:are you|am i (?:talking|speaking|chatting|writing) (?:to|with))(?: (?:really|actually|just|only))* ${oneOrTwo(EN, "or(?: just)?")}`)],
  ["fr", only(`(?:es[- ]tu|[êe]tes[- ]vous|(?:est-ce que )?(?:vous [êe]tes|tu es|je parle (?:à|avec)))(?: vraiment)? ${oneOrTwo(FR, "ou(?: juste)?(?: à| avec)?")}`)],
  ["tr", only(`(?:sen |siz )?${oneOrTwo(TR, "yoksa")}`)],
  ["ru", only(`(?:ты|вы)(?: (?:правда|действительно|точно|просто))* ${oneOrTwo(RU, "или")}`)],
  ["uk", only(`(?:ти|ви)(?: (?:справді|дійсно|просто))* ${oneOrTwo(UK, "(?:чи|або)")}`)],
  ["ar", only(`(?:هل )?(?:إنتي?|انتي?|أنتي?|حضرتك|(?:أنا |انا )?بكلم)(?: (?:فعلا|بجد))? ${oneOrTwo(AR, "(?:ولا|أم|ام|أو|او)")}`)],
];

/** The fixed reply to "are you a person", or null: then the turn runs as always. The whole message counts, brackets too. */
export function whoReply(message: string): { lang: MentorLang; text: string } | null {
  // A phone writes the Turkish capital İ by itself; without this it matches no small i.
  const text = message.normalize("NFC").replace(/İ/g, "i").replace(/\s+/g, " ").trim();
  const hit = WHO.find(([, re]) => re.test(text));
  return hit ? { lang: hit[0], text: WHO_REPLY[hit[0]] } : null;
}

const TOPIC_RULES =
  "The learner does not see the rows or the tool data. Never write row, key, keyed answer, distractor, Schlüssel, Lösungsschlüssel or 'laut Übungsfrage', and on a topic question never mention options of a row: state the fact itself, the app shows where it comes from. " +
  "Say an English medical word in an English answer first, the German term of the exam once in brackets. In a German answer give no English words in brackets.";

/** The brain with the answer fixes. Before the learner has answered it is the same brain, call for call. */
export function withAnswerFixes(brain: Brain): Brain {
  const early = (ctx: TurnContext) => ctx.mode === "explain" && ctx.answered === false;
  return {
    tools: brain.tools,
    buildSystem: (ctx) => {
      const blocks = brain.buildSystem(ctx);
      // After the last cache breakpoint, so the shared prefix stays the same.
      return early(ctx) || !ctx.v2 ? blocks : [...blocks, { type: "text", text: TOPIC_RULES }];
    },
    runTool: (name, input, ctx) => brain.runTool(name, input, ctx),
    validate: (answer, facts, retrievedIds) => brain.validate(answer, facts, retrievedIds),
    ...(brain.resolveFact ? { resolveFact: (id: string) => brain.resolveFact!(id) } : {}),
  };
}

/** "Medizinische Fachfragen ohne Übungsfrage beantworte ich nicht" is not true while the bank answers topics. */
export function fixedLine(text: string, lang: MentorLang): string {
  return text.trim() === conceptRefusalLine(lang) ? V2_FIXED_NO_MATCH[lang] : text;
}
export const fixedBlocks = (blocks: readonly MentorAnswerBlock[], lang: MentorLang): MentorAnswerBlock[] => blocks.map((b) => ({ ...b, text: fixedLine(b.text, lang) }));
