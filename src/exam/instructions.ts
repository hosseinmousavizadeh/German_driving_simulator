import type { Manoeuvre } from '../world/types';
import type { RouteStep } from './route';

export interface Utterance {
  text: string;
  /** Simulation time when it was said. */
  time: number;
  priority: 'ROUTE' | 'TASK' | 'INFO';
}

const TURN_WORDS: Record<Manoeuvre, string> = {
  LEFT: 'links',
  RIGHT: 'rechts',
  STRAIGHT: 'geradeaus',
  U_TURN: 'wenden',
};

/** German examiner phrases (RULES.md §7). */
export function routeInstruction(step: RouteStep, second?: RouteStep, near = false): string {
  if (step.manoeuvre === 'STRAIGHT') {
    if (second && second.manoeuvre !== 'STRAIGHT') {
      return `Folgen Sie bitte dem Straßenverlauf, an der übernächsten Möglichkeit ${TURN_WORDS[second.manoeuvre]}.`;
    }
    return 'Folgen Sie bitte dem Straßenverlauf.';
  }
  const where = near ? 'Jetzt bitte' : 'An der nächsten Kreuzung bitte';
  const street = step.intoRoadName ? ` in die ${step.intoRoadName}` : '';
  return `${where} ${TURN_WORDS[step.manoeuvre]}${near ? '' : street}.`;
}

export const PHRASES = {
  welcome:
    'Guten Tag. Ich bin Ihr Prüfer. Fahren Sie bitte los, wenn Sie bereit sind, und folgen Sie meinen Anweisungen.',
  roundabout: 'Im Kreisverkehr bitte die zweite Ausfahrt nehmen.',
  pullOver: 'Fahren Sie bitte rechts ran und halten Sie an.',
  continueDriving: 'Fahren Sie bitte weiter.',
  autobahn: 'Folgen Sie bitte der Beschilderung Richtung Autobahn.',
  parallelParking: 'Parken Sie bitte rückwärts in die Parklücke rechts ein.',
  perpendicularParking: 'Parken Sie bitte rückwärts in die Parkbucht ein.',
  turnAround: 'Bitte wenden Sie unter Zuhilfenahme des Rückwärtsgangs.',
  emergencyStop: 'Machen Sie bitte eine Gefahrenbremsung!',
  examPassed: 'Die Prüfung ist beendet. Sie haben bestanden. Herzlichen Glückwunsch!',
  examFailed: 'Die Prüfung ist beendet. Leider haben Sie nicht bestanden.',
  deviation: 'Kein Problem, folgen Sie bitte weiter dem Straßenverlauf.',
  thirty: 'Achten Sie bitte auf die Tempo-30-Zone.',
};

/** Speaks German instructions with the browser voice, if available and allowed. */
export class Voice {
  private enabled: boolean;
  private voice: SpeechSynthesisVoice | null = null;

  constructor(enabled: boolean) {
    this.enabled = enabled;
    if (typeof speechSynthesis === 'undefined') {
      this.enabled = false;
      return;
    }
    const pick = (): void => {
      const voices = speechSynthesis.getVoices();
      this.voice = voices.find((v) => v.lang.toLowerCase().startsWith('de')) ?? null;
    };
    pick();
    speechSynthesis.addEventListener?.('voiceschanged', pick);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  say(text: string): void {
    if (!this.enabled || typeof speechSynthesis === 'undefined') return;
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'de-DE';
      utterance.rate = 1.02;
      utterance.pitch = 1;
      if (this.voice) utterance.voice = this.voice;
      speechSynthesis.cancel();
      speechSynthesis.speak(utterance);
    } catch {
      /* speech is a nice-to-have */
    }
  }
}
