import type { MentorLang } from './contract';
import type { OfficialSitting } from '@/lib/exam-dates';

/** Values arrive from get_dates; this formatter never computes days or decides openness. */
const COPY = {
  de: { registration: 'Anmeldung', until: 'bis', days: { one: 'noch {n} Tag', other: 'noch {n} Tage' }, open: 'offen', future: 'noch nicht offen', closed: 'geschlossen', sitting: 'Termin' },
  en: { registration: 'Registration', until: 'until', days: { one: '{n} day left', other: '{n} days left' }, open: 'open', future: 'not open yet', closed: 'closed', sitting: 'Sitting' },
  ru: { registration: 'Регистрация', until: 'до', days: { one: 'остался {n} день', few: 'осталось {n} дня', other: 'осталось {n} дней' }, open: 'открыта', future: 'ещё не открыта', closed: 'закрыта', sitting: 'Дата экзамена' },
  uk: { registration: 'Реєстрація', until: 'до', days: { one: 'залишився {n} день', few: 'залишилося {n} дні', other: 'залишилося {n} днів' }, open: 'відкрита', future: 'ще не відкрита', closed: 'закрита', sitting: 'Дата іспиту' },
  tr: { registration: 'Kayıt', until: 'son tarih', days: { other: '{n} gün kaldı' }, open: 'açık', future: 'henüz açılmadı', closed: 'kapandı', sitting: 'Sınav tarihi' },
  fr: { registration: 'Inscription', until: "jusqu’au", days: { one: '{n} jour restant', other: '{n} jours restants' }, open: 'ouverte', future: 'pas encore ouverte', closed: 'fermée', sitting: 'Date de l’examen' },
  // a-ai-fix-1106: Egyptian Arabic, from the former AR_DEADLINE_DRAFT (auto-approved under [name]'s 29 Oct ruling).
  ar: { registration: 'التسجيل في', until: 'لحد', days: { few: 'فاضل {n} أيام', other: 'فاضل {n} يوم' }, open: 'مفتوح', future: 'لسه ما فتحش', closed: 'اتقفل', sitting: 'ميعاد الامتحان' },
} as const;

/** Date locale per answer language. Arabic keeps Latin digits ("15 ديسمبر 2026"), which the validator and the date chips match. */
export function dateLocale(lang: MentorLang): string {
  return lang === 'ar' ? 'ar-EG-u-nu-latn' : lang;
}

/** Plural-correct days-left phrase (RU/UK/TR/FR wording stays draft until native review). */
export function daysPhrase(lang: MentorLang, n: number): string {
  const forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string } = COPY[lang].days;
  const rule = new Intl.PluralRules(lang).select(n);
  return (forms[rule] ?? forms.other).replace('{n}', String(n));
}

/**
 * a-mentor-cut-1228: a filing cutoff is the last day to hand in the application, never "registration". The second
 * line names the registration day another publisher prints for the same sitting; the third says what is not settled.
 */
const FILING: Record<MentorLang, { file: string; passed: string; registration: string; where: string; confirm: string }> = {
  de: { file: 'Antrag einreichen bis', passed: 'Frist abgelaufen', registration: 'Anmeldung laut Terminliste der Medizinischen Universität Innsbruck', where: 'und zwar an der Universität, an der Sie den Antrag eingereicht haben', confirm: 'Welches Datum für Sie zählt, ist nicht offiziell geklärt. Bitte lassen Sie es sich von der MedUni Wien bestätigen.' },
  en: { file: 'hand in the application by', passed: 'deadline passed', registration: 'Registration according to the dates list of the Medical University of Innsbruck', where: 'at the university where you handed in the application', confirm: 'Which date counts for you is not officially settled. Please ask MedUni Vienna to confirm it.' },
  ru: { file: 'подать заявление до', passed: 'срок истёк', registration: 'Регистрация по списку дат Медицинского университета Инсбрука', where: 'в университете, куда вы подали заявление', confirm: 'Какая дата действует для вас, официально не уточнено. Пожалуйста, попросите MedUni Wien это подтвердить.' },
  uk: { file: 'подати заяву до', passed: 'строк минув', registration: 'Реєстрація за списком дат Медичного університету Інсбрука', where: 'в університеті, куди ви подали заяву', confirm: 'Яка дата діє для вас, офіційно не уточнено. Будь ласка, попросіть MedUni Wien це підтвердити.' },
  tr: { file: 'başvuruyu teslim etmek için son tarih', passed: 'süre doldu', registration: 'Innsbruck Tıp Üniversitesi tarih listesine göre kayıt', where: 'başvurunuzu verdiğiniz üniversitede', confirm: 'Sizin için hangi tarihin geçerli olduğu resmî olarak netleşmedi. Lütfen bunu MedUni Wien ile teyit edin.' },
  fr: { file: 'déposer la demande jusqu’au', passed: 'délai dépassé', registration: 'Inscription selon la liste des dates de l’Université de médecine d’Innsbruck', where: 'à l’université où vous avez déposé votre demande', confirm: 'La date qui compte pour vous n’est pas officiellement établie. Veuillez demander confirmation à la MedUni Wien.' },
  ar: { file: 'تقديم الطلب لحد', passed: 'الميعاد فات', registration: 'التسجيل حسب قائمة مواعيد جامعة Innsbruck الطبية', where: 'في الجامعة اللي قدمت فيها الطلب', confirm: 'لسه مش محدد رسمياً أنهي ميعاد بينطبق عليك. من فضلك اسأل MedUni Wien عشان يأكدوهولك.' },
};

/** a-mentor-feb-reg-1228: opens the lines about an earlier sitting that only a learner who already filed can still register for. */
const ALREADY_FILED: Record<MentorLang, string> = {
  de: 'Wenn Sie den Antrag schon eingereicht haben, gibt es noch einen früheren Termin.',
  en: 'If you have already handed in the application, there is still an earlier sitting.',
  ru: 'Если вы уже подали заявление, есть ещё более ранняя дата экзамена.',
  uk: 'Якщо ви вже подали заяву, є ще раніша дата іспиту.',
  tr: 'Başvurunuzu zaten verdiyseniz daha erken bir sınav tarihi de var.',
  fr: 'Si vous avez déjà déposé votre demande, il existe encore une date d’examen plus proche.',
  ar: 'لو قدمت الطلب خلاص، لسه فيه ميعاد امتحان أقرب.',
};
export const alreadyFiledLine = (lang: MentorLang): string => ALREADY_FILED[lang] ?? ALREADY_FILED.en;

export const longDate = (iso: string, lang: MentorLang) => new Intl.DateTimeFormat(dateLocale(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Vienna' }).format(new Date(`${iso}T12:00:00Z`));

type WindowStatus = { status: string; daysUntilClose: number | null };

/** "7. Januar 2027, noch 10 Tage (offen)": the closing day with the days left and the state the tool computed. */
function closingWords(iso: string, lang: MentorLang, status: WindowStatus, closed: string): string {
  const days = status.daysUntilClose === null ? '' : `${lang === 'ar' ? '، ' : ', '}${daysPhrase(lang, status.daysUntilClose)}`;
  const state = status.status === 'open' ? COPY[lang].open : status.status === 'closed' ? closed : COPY[lang].future;
  return `${longDate(iso, lang)}${days} (${state})`;
}

export function deadlineTemplate(sitting: OfficialSitting, lang: MentorLang, status: WindowStatus): { closing_line: string; sitting_line: string } | null {
  if (!sitting.registration_closes || !['open', 'not_yet_open', 'closed'].includes(status.status)) return null;
  const activeLang = lang in COPY ? lang : 'en';
  const copy = COPY[activeLang];
  const label = activeLang === 'de' ? sitting.learner_label.de : sitting.learner_label.en;
  const closing = sitting.deadline_type === 'filing_cutoff'
    ? `${label}: ${FILING[activeLang].file} ${closingWords(sitting.registration_closes, activeLang, status, FILING[activeLang].passed)}`
    : `${copy.registration} ${label}: ${copy.until} ${closingWords(sitting.registration_closes, activeLang, status, copy.closed)}`;
  return { closing_line: `**${closing}.**`, sitting_line: `${copy.sitting}: ${longDate(sitting.date, activeLang)}.` };
}

/** The registration day another publisher prints for a sitting whose own row is a filing cutoff, plus the open question. */
export function otherDateTemplate(registration: OfficialSitting, lang: MentorLang, status: WindowStatus, sameDay = false): { date_line: string; confirm_line?: string } | null {
  if (!registration.registration_closes || !['open', 'not_yet_open', 'closed'].includes(status.status)) return null;
  const activeLang = lang in COPY ? lang : 'en';
  const copy = COPY[activeLang];
  const t = FILING[activeLang];
  return { date_line: `${t.registration}: ${copy.until} ${closingWords(registration.registration_closes, activeLang, status, copy.closed)}${activeLang === 'ar' ? '،' : ','} ${t.where}.`, ...(sameDay ? {} : { confirm_line: t.confirm }) };
}

/** Day and place of a sitting, no deadline. */
export function sittingDayLine(date: string, place: string, lang: MentorLang): string {
  const activeLang = lang in COPY ? lang : 'en';
  return `${COPY[activeLang].sitting}: ${longDate(date, activeLang)}${activeLang === 'ar' ? '،' : ','} MedUni ${place}.`;
}
