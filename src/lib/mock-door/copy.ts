/**
 * Texts of the mock exam line (a-mock-door-1227). The facts are those of the locked mock
 * exam page (te gate_body): time limit, results, part of Pro. No length and no question
 * count (the official length is not settled), no price, no promise. German uses Sie,
 * Arabic is Egyptian; other languages read English.
 */
export type MockDoorLang = "de" | "en" | "ar";

export interface MockDoorCopy {
  /** Accessible name of the block. */
  region: string;
  /** {exam} = the bank's name (getExamLabel, full). */
  line: string;
  cta: string;
  close: string;
}

export const MOCK_DOOR_COPY: Record<MockDoorLang, MockDoorCopy> = {
  de: {
    region: "Hinweis zur Probeprüfung",
    line: "Für {exam} gibt es auch eine Probeprüfung mit Zeitlimit und Auswertung. Sie ist Teil von Pro.",
    cta: "Probeprüfung ansehen",
    close: "Hinweis schließen",
  },
  en: {
    region: "Note about the mock exam",
    line: "There is also a mock exam for {exam}, with a time limit and results. It is part of Pro.",
    cta: "See the mock exam",
    close: "Close this note",
  },
  ar: {
    region: "ملاحظة عن الامتحان التجريبي",
    line: "فيه كمان امتحان تجريبي لـ {exam}، بوقت محدد ونتيجة في الآخر. وده جزء من Pro.",
    cta: "شوف الامتحان التجريبي",
    close: "اقفل الملاحظة",
  },
};

/** Arabic for a learner who chose Arabic, else the language the page renders. */
export function mockDoorLang(preference: string, rendered: string): MockDoorLang {
  if (preference === "ar") return "ar";
  return rendered === "de" ? "de" : "en";
}
