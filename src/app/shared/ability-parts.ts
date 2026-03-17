import type { Ability } from '../services/pokemon.models';

/** An ability found in the description of another one */
export interface AbilityPart {
  name: string;
  description: string;
}

const SEPARATOR = /\s+\+\s+/;
const key = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9>]+/g, ' ')
    .trim();

/** Ability named by a piece of description: "Iron Fist", "It levitates. Aroma Veil"… */
function find(
  piece: string,
  next: string | undefined,
  byName: ReadonlyMap<string, Ability>,
): Ability | null {
  const texts = [piece, ...piece.split(/[.;]\s*/), piece.replace(/^.*\balso has /i, '')];
  for (const text of texts) {
    const name = key(text);
    const found = byName.get(name) ?? byName.get(name.replace(/s$/, ''));
    if (found) return found;
  }
  // "Fatal + Deadly Precision"
  const last = next && key(next).split(' ').pop();
  return (last && byName.get(`${key(piece)} ${last}`)) || null;
}

/**
 * Abilities that are several others in one ("Iron Fist + Reckless."): those others, with what they
 * do. Empty for a plain ability.
 */
export function abilityParts(
  ability: Pick<Ability, 'name' | 'description'>,
  byName: ReadonlyMap<string, Ability>,
  seen: ReadonlySet<string> = new Set(),
): AbilityPart[] {
  const pieces = ability.description.split(SEPARATOR);
  if (pieces.length < 2) return [];
  const known = new Set([...seen, ability.name]);
  const parts: AbilityPart[] = [];
  pieces.forEach((piece, i) => {
    const part = find(piece, pieces[i + 1], byName);
    if (!part || known.has(part.name)) return;
    const inner = abilityParts(part, byName, known);
    // Made of known abilities only: its own description would say nothing more
    const plain = inner.length === part.description.split(SEPARATOR).length;
    for (const p of plain ? inner : [part, ...inner]) {
      if (!parts.some((other) => other.name === p.name)) {
        parts.push({ name: p.name, description: p.description });
      }
    }
  });
  return parts;
}

/** Abilities by name, as abilityParts looks them up */
export function abilitiesByName(abilities: Iterable<Ability>): Map<string, Ability> {
  const byName = new Map<string, Ability>();
  for (const a of abilities) if (!byName.has(key(a.name))) byName.set(key(a.name), a);
  return byName;
}
