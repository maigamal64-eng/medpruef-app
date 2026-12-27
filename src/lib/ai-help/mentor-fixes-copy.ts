/**
 * assistant-1225 (switch `ai_answer_fixes`): the fixed lines of the mentor. Code-owned: the model never
 * writes them and the validator never sees them. DE and EN in the product's voice, Arabic in
 * Egyptian register and without a gender; fr, tr, ru and uk are drafts that need native review.
 */
import type { MentorLang } from "@/lib/mentor/contract";

type Lines = Readonly<Record<MentorLang, string>>;

export const WHO_REPLY: Lines = {
  de: "Ich bin eine KI, kein Mensch. Ich helfe Ihnen bei Übungsfragen, Terminen und Fristen. Meine Antworten können Fehler enthalten.",
  en: "I am an AI, not a person. I help with practice questions, dates and deadlines. My answers may contain errors.",
  ar: "أنا ذكاء اصطناعي، مش إنسان. بساعد في أسئلة التدريب والمواعيد وآخر ميعاد للتسجيل. وإجاباتي ممكن يكون فيها أخطاء.",
  fr: "Je suis une IA, pas une personne. Je vous aide pour les questions d'entraînement, les dates et les délais. Mes réponses peuvent contenir des erreurs.",
  tr: "Ben bir yapay zekâyım, insan değilim. Alıştırma soruları, tarihler ve son başvuru günleri konusunda yardımcı olurum. Yanıtlarımda hata olabilir.",
  ru: "Я искусственный интеллект, а не человек. Я помогаю с тренировочными вопросами, датами и сроками. В моих ответах могут быть ошибки.",
  uk: "Я штучний інтелект, а не людина. Я допомагаю з тренувальними запитаннями, датами та термінами. У моїх відповідях можуть бути помилки.",
};

/** Replaces the UC13 line while the bank answers medical topics (find_questions found nothing that fits). */
export const V2_FIXED_NO_MATCH: Lines = {
  de: "Dazu finde ich keine passende Übungsfrage, deshalb beantworte ich das nicht. Versuchen Sie es mit einem anderen Fachbegriff, oder üben Sie das Fach: Nach Ihrer Antwort erkläre ich Ihnen die Frage.",
  en: "I find no matching practice question for this, so I do not answer it. Try another medical term, or practise the subject: after your answer I explain the question.",
  ar: "مفيش عندي سؤال تدريب مناسب للموضوع ده، فمش هجاوب عليه. ممكن تجربة مصطلح طبي تاني، أو حل أسئلة في المادة، وبعد الإجابة هشرح السؤال.",
  fr: "Je ne trouve pas de question d'entraînement qui corresponde, je n'y réponds donc pas. Essayez un autre terme médical ou entraînez-vous dans la matière : après votre réponse, je vous explique la question.",
  tr: "Buna uyan bir alıştırma sorusu bulamıyorum, bu yüzden yanıtlamıyorum. Başka bir tıbbi terim deneyin ya da bu alanda soru çözün: yanıtınızdan sonra soruyu açıklarım.",
  ru: "Я не нахожу подходящего тренировочного вопроса, поэтому не отвечаю. Попробуйте другой медицинский термин или решайте вопросы по этому предмету: после вашего ответа я объясню вопрос.",
  uk: "Я не знаходжу відповідного тренувального запитання, тому не відповідаю. Спробуйте інший медичний термін або розв'язуйте запитання з цього предмета: після вашої відповіді я поясню запитання.",
};
