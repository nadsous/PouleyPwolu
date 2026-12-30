// Défilement lié de l'aperçu multi-écrans (parent.js, screens). Seulement dans ses trois vues.
export class PouleyEcransChild extends JSWindowActorChild {
  handleEvent({ target }) {
    const win = this.contentWindow;
    if (target !== this.document || !win) return;
    // Défilement demandé par une autre vue : ne pas le renvoyer.
    if (this.asked != null && Math.abs(win.scrollY - this.asked) < 2) return;
    this.asked = null;
    this.sendAsyncMessage("scroll", win.scrollMaxY ? win.scrollY / win.scrollMaxY : 0);
  }
  receiveMessage({ data }) {
    const win = this.contentWindow;
    if (!win) return;
    this.asked = Math.round(data * win.scrollMaxY);
    win.scrollTo({ top: this.asked, left: win.scrollX, behavior: "instant" });
  }
}
export class PouleyEcransParent extends JSWindowActorParent {
  receiveMessage({ data }) {
    this.browsingContext.embedderElement?.pouleyScroll?.(data);
  }
}
