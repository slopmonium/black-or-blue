// "Is this right?": the choices offered for a held answer, and what an answer teaches.

import type { Label, Verdict } from '../analysis';
import { sureLevel } from './reading';

export interface HeldChoices {
  question: string;
  showYes: boolean;
  showBlack: boolean;
  showBlue: boolean;
  blackText: string;
  blueText: string;
}

/** Sure answers can be confirmed or corrected; unsure ones ask what it really is. */
export function heldChoices(label: Verdict, sure: number): HeldChoices {
  const unsure = sureLevel(sure) === 'low';
  const no = !unsure && label !== 'neither' ? 'No, it' : 'It';
  return {
    question: unsure ? 'What is it really?' : 'Is this right?',
    showYes: !unsure,
    showBlack: unsure || label !== 'black',
    showBlue: unsure || label !== 'blue',
    blackText: `${no}'s black`,
    blueText: `${no}'s blue`,
  };
}

/** The thank-you after teaching: a confirmation is an example; a correction moves the line. */
export function teachMessage(answer: Verdict, sure: number, taught: Label): string {
  const confirmed = answer === taught && sureLevel(sure) !== 'low';
  return confirmed ? `Thanks! Saved as an example of ${taught}.` : `Thanks! It will lean towards ${taught} for fabric like this.`;
}
