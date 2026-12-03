// Follow-ups: when you say you need to do something ("I need to renew my passport"), Aislet offers to remind you.
// Found by rules, not the model, so it costs nothing on a phone and never changes how replies are written. It only
// offers: nothing is set until you tap a time, and a question, or a request for help, is never taken as a to-do.

/** A to-do said in a message, worded for a reminder ("Renew your passport"), or null when there isn't one. */
export function todoFrom(message: string): string | null {
  const text = message.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  if (!text || text.length > 400) return null;
  // A question or a request for help is asking Aislet, not telling it about a to-do.
  if (/\?/.test(text)) return null;
  if (/^(?:please |pls |can you|could you|would you|will you|help|write|draft|make|create|give|tell|explain|show|find|translate|summari[sz]e)\b/i.test(text)) return null;
  if (/\b(?:help me|can you|could you|for me)\b/i.test(text)) return null;
  const m = /\b[iI](?:'ve got to| (?:really |still |definitely |just )?(?:need to|have to|must|should|ought to|have got to|gotta|mustn't forget to|must not forget to|need to remember to|have to remember to))\s+([^.!;\n]+)/.exec(text);
  if (!m) return null;
  let todo = m[1]
    .split(/,? (?:but|because|cos|since|so that|so|and then|though|although|before i|after i|when i|if i)\b/i)[0]
    .replace(/[,\s]+$/, '')
    .trim();
  // Thinking, not doing: these are what the chat is for, not something to be reminded of.
  if (/^(?:know|understand|learn about|figure out|work out|decide|choose|think|find out|be |say|admit|tell you|ask you|go to (?:bed|sleep)|sleep|stop|calm down|relax|chill)\b/i.test(todo)) return null;
  const words = todo.split(' ').length;
  if (words < 2 || words > 10) return null;
  todo = todo
    .replace(/\bmy\b/gi, 'your').replace(/\bmyself\b/gi, 'yourself').replace(/\bmine\b/gi, 'yours')
    .replace(/\bme\b/gi, 'you').replace(/\bI'm\b/g, "you're").replace(/\bI\b/g, 'you');
  return todo.charAt(0).toUpperCase() + todo.slice(1);
}

/** When a reminder offered now would go off: this evening (only before 6pm), tomorrow morning, or a week today. */
export function reminderTimes(now = new Date()): { label: string; at: number }[] {
  const at = (days: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d.getTime();
  };
  const times = [
    { label: 'This evening', at: at(0, 19) },
    { label: 'Tomorrow', at: at(1, 9) },
    { label: 'Next week', at: at(7, 9) },
  ];
  return now.getHours() < 18 ? times : times.slice(1);
}
