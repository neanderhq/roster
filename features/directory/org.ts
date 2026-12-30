// Shared by the server and the browser. No server-only imports.

export type OrgPerson = { id: string; name: string; title: string | null; department: string | null; departmentId: string | null; managerId: string | null };

export type Org = {
  byId: ReadonlyMap<string, OrgPerson>;
  /** People at the top who lead a team. */
  tops: string[];
  /** People with neither a manager nor a team here. */
  alone: string[];
  reports: ReadonlyMap<string, string[]>;
  /** Who each person hangs under. Missing for a top. */
  parent: ReadonlyMap<string, string>;
};

/**
 * The tree of who reports to whom, in the order given. Someone whose manager is not in the list,
 * such as a deactivated one, starts a tree of their own. A loop of managers is cut once, so
 * everyone appears exactly once.
 */
export function buildOrg(people: readonly OrgPerson[]): Org {
  const byId = new Map(people.map((person) => [person.id, person]));
  const parent = new Map<string, string>();
  for (const { id, managerId } of people) if (managerId && managerId !== id && byId.has(managerId)) parent.set(id, managerId);

  const settled = new Set<string>();
  for (const { id } of people) {
    const trail = new Set<string>();
    let at: string | undefined = id;
    while (at && !settled.has(at) && !trail.has(at)) {
      trail.add(at);
      at = parent.get(at);
    }
    if (at && trail.has(at)) parent.delete(at);
    for (const step of trail) settled.add(step);
  }

  const reports = new Map<string, string[]>();
  for (const { id } of people) {
    const manager = parent.get(id);
    if (manager) reports.set(manager, [...(reports.get(manager) ?? []), id]);
  }
  const roots = people.filter((person) => !parent.has(person.id)).map((person) => person.id);
  return { byId, parent, reports, tops: roots.filter((id) => reports.has(id)), alone: roots.filter((id) => !reports.has(id)) };
}

/** Everyone above a person, nearest first. */
export function above(org: Org, id: string): string[] {
  const line: string[] = [];
  for (let at = org.parent.get(id); at; at = org.parent.get(at)) line.push(at);
  return line;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function findPeople(people: readonly OrgPerson[], term: string): string[] {
  const wanted = plain(term.trim());
  return wanted ? people.filter((person) => plain(`${person.name}\n${person.title ?? ""}`).includes(wanted)).map((person) => person.id) : [];
}
