const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const plain = (text: string) =>
  text
    .replace(/[’]/g, "'")
    .replace(/[,!?…]+|\.+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Whether a command does nothing but call for the character: "Mara", "I want Mara", "hey Mara, please". */
export function callsFor(text: string, name: string): boolean {
  const asked = "(?:(?:hey|hi|hello|please|i (?:want|need|miss|missed)|give me|talk to|switch to|bring(?: me)?|be|where(?:'s| is)) )*";
  return new RegExp(`^${asked}(?:my )?${escape(plain(name))}(?: (?:mode|now|please|back))*$`, "i").test(plain(text));
}

const EDITH = "e\\.?d\\.?i\\.?t\\.?h";
const END = new RegExp(
  `^(?:(?:ok|okay) )?(?:end (?:the )?scene|stop (?:the )?(?:scene|roleplay)|(?:go )?back to (?:work|${EDITH})|(?:i want |give me )?${EDITH}(?: back)?)$`,
  "i",
);
/** Whether a command only asks to end the scene and have E.D.I.T.H. back. */
export const endsScene = (text: string): boolean => END.test(plain(text));
