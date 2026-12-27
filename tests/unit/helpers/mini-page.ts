/**
 * A page small enough to read, for tests that run a real screen: react-dom mounts into it, effects run, a button
 * can be tapped and the tab reloaded. The repo has no DOM package, and this is no general one: it knows what
 * react-dom and the mentor screens touch (tree, attributes, listeners, focus, address, storage). No layout, no CSS,
 * no HTML parser. Import it before anything that loads react-dom, which looks for a window once.
 */
type Listener = ((event: MiniEvent) => void) | { handleEvent(event: MiniEvent): void };

export class MiniEvent {
  target: MiniTarget | null = null;
  currentTarget: MiniTarget | null = null;
  defaultPrevented = false;
  stopped = false;
  timeStamp = Date.now();
  constructor(readonly type: string, readonly bubbles = true, readonly cancelable = true) {}
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
}

class MiniTarget {
  private listeners: Array<{ type: string; run: Listener; capture: boolean }> = [];
  addEventListener(type: string, run: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === "object" ? !!options.capture : !!options;
    if (!this.listeners.some((l) => l.type === type && l.run === run && l.capture === capture)) this.listeners.push({ type, run, capture });
  }
  removeEventListener(type: string, run: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === "object" ? !!options.capture : !!options;
    this.listeners = this.listeners.filter((l) => l.type !== type || l.run !== run || l.capture !== capture);
  }
  /** Down to the target, then up again, as a browser does. */
  dispatchEvent(event: MiniEvent): boolean {
    event.target = this;
    const path: MiniTarget[] = [this];
    for (let at = this instanceof MiniNode ? this.parentNode : null; at; at = at.parentNode) path.push(at);
    const visit = (at: MiniTarget, capture: boolean) => {
      event.currentTarget = at;
      for (const l of at.listeners.filter((x) => x.type === event.type && x.capture === capture)) {
        if (typeof l.run === "function") l.run(event); else l.run.handleEvent(event);
      }
    };
    for (const at of [...path].reverse()) if (!event.stopped) visit(at, true);
    for (const at of event.bubbles ? path : [this]) if (!event.stopped) visit(at, false);
    return !event.defaultPrevented;
  }
}

export class MiniNode extends MiniTarget {
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];
  constructor(readonly nodeType: number, readonly nodeName: string, readonly ownerDocument: MiniDocument | null) { super(); }
  get firstChild(): MiniNode | null { return this.childNodes[0] ?? null; }
  get lastChild(): MiniNode | null { return this.childNodes.at(-1) ?? null; }
  get nextSibling(): MiniNode | null { const all = this.parentNode?.childNodes; return all?.[all.indexOf(this) + 1] ?? null; }
  get parentElement() { return this.parentNode instanceof MiniElement ? this.parentNode : null; }
  get isConnected(): boolean { return this.parentNode ? this.parentNode.isConnected : this.nodeType === 9; }
  contains(other: MiniNode | null): boolean { for (let at = other; at; at = at.parentNode) if (at === this) return true; return false; }
  insertBefore(node: MiniNode, before: MiniNode | null) {
    node.parentNode?.removeChild(node);
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: MiniNode) { return this.insertBefore(node, null); }
  removeChild(node: MiniNode) { this.childNodes = this.childNodes.filter((c) => c !== node); node.parentNode = null; return node; }
  get textContent(): string { return this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(text: string) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    if (text) this.appendChild(this.ownerDocument!.createTextNode(text));
  }
}

class MiniText extends MiniNode {
  constructor(public nodeValue: string, doc: MiniDocument) { super(3, "#text", doc); }
  get data() { return this.nodeValue; }
  set data(text: string) { this.nodeValue = text; }
  override get textContent() { return this.nodeValue; }
  override set textContent(text: string) { this.nodeValue = text; }
}

class MiniStyle { [name: string]: unknown; setProperty(name: string, value: string) { this[name] = value; } }

export class MiniElement extends MiniNode {
  readonly style = new MiniStyle();
  readonly tagName: string;
  private attributes = new Map<string, string>();
  tabIndex = -1;
  scrollTop = 0;
  readonly scrollHeight = 0; readonly clientHeight = 0; readonly offsetHeight = 0;
  private typed = "";
  constructor(name: string, readonly namespaceURI: string, doc: MiniDocument) { super(1, namespaceURI.endsWith("xhtml") ? name.toUpperCase() : name, doc); this.tagName = this.nodeName; }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  setAttribute(name: string, value: unknown) { this.attributes.set(name, String(value)); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  get disabled() { return this.hasAttribute("disabled"); }
  get value() { return this.typed; }
  set value(text: string) { this.typed = String(text); }
  defaultValue = "";
  get children() { return this.childNodes.filter((c): c is MiniElement => c instanceof MiniElement); }
  get offsetParent() { return this.parentNode; }
  /** Every element below this one, in reading order. */
  all(): MiniElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll() { return this.all(); }
  closest() { return null; }
  getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0 }; }
  setSelectionRange() {}
  scrollTo() {}
  focus() { this.ownerDocument!.activeElement = this; }
  blur() { this.ownerDocument!.activeElement = this.ownerDocument!.body; }
  click() { if (!this.disabled) this.dispatchEvent(new MiniEvent("click")); }
}

const HTML = "http://www.w3.org/1999/xhtml";
export class MiniDocument extends MiniNode {
  readonly documentElement: MiniElement;
  readonly body: MiniElement;
  activeElement: MiniElement;
  visibilityState = "visible";
  defaultView: unknown = null;
  /** react-dom looks for this name to know that typing sends "input". */
  readonly oninput = null;
  constructor() {
    super(9, "#document", null);
    this.documentElement = this.appendChild(new MiniElement("html", HTML, this)) as MiniElement;
    this.body = this.documentElement.appendChild(new MiniElement("body", HTML, this)) as MiniElement;
    this.activeElement = this.body;
  }
  createElement(name: string) { return new MiniElement(name, HTML, this); }
  createElementNS(space: string, name: string) { return new MiniElement(name, space, this); }
  createTextNode(text: string) { return new MiniText(text, this); }
  getElementById(id: string) { return this.documentElement.all().find((e) => e.getAttribute("id") === id) ?? null; }
}

/** `blocked` = the browser refuses to keep anything (quota, private mode): "write" on writing, "all" on reading too. */
export class MiniStorage {
  blocked: false | "write" | "all" = false;
  private items = new Map<string, string>();
  getItem(key: string) { if (this.blocked === "all") throw new Error("SecurityError"); return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { if (this.blocked) throw new Error("QuotaExceededError"); this.items.set(key, String(value)); }
  removeItem(key: string) { if (this.blocked === "all") throw new Error("SecurityError"); this.items.delete(key); }
  clear() { this.items.clear(); }
}

const events = new MiniTarget();
const entries: Array<{ url: URL; state: unknown }> = [{ url: new URL("https://medpruf.com/mentor"), state: null }];
const go = (state: unknown, to?: string) => ({ url: to ? new URL(to, entries.at(-1)!.url) : entries.at(-1)!.url, state });
export const page = {
  document: new MiniDocument(), sessionStorage: new MiniStorage(), localStorage: new MiniStorage(),
  history: {
    get state() { return entries.at(-1)!.state; }, get length() { return entries.length; },
    pushState(state: unknown, _title: string, to?: string) { entries.push(go(state, to)); },
    replaceState(state: unknown, _title: string, to?: string) { entries[entries.length - 1] = go(state, to); },
    back() { if (entries.length > 1) entries.pop(); setTimeout(() => events.dispatchEvent(new MiniEvent("popstate")), 0); },
  },
  get location() { return entries.at(-1)!.url; },
};

const window = Object.assign(globalThis, {
  document: page.document, sessionStorage: page.sessionStorage, localStorage: page.localStorage, history: page.history,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
  HTMLElement: MiniElement, HTMLIFrameElement: class {},
}) as unknown as Record<string, unknown>;
Object.defineProperty(globalThis, "location", { get: () => page.location, configurable: true });
window.window = globalThis;
page.document.defaultView = globalThis;
