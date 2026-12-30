// Erreurs JavaScript d'un onglet pendant un rapport de bug (watchErrors dans parent.js).
// Lues dans le processus de la page : au-delà, une erreur ne dit plus de quelle fenêtre elle vient.
export class PouleyRapportChild extends JSWindowActorChild {
  handleEvent() {} // DOMWindowCreated crée l'acteur ; la suite est dans actorCreated.
  actorCreated() {
    if (this.browsingContext.browserId !== Services.cpmm.sharedData.get("pouley:rapport")) return;
    const id = this.manager.innerWindowId;
    let left = 200;
    this.listener = { observe: (m) => {
      if (!(m instanceof Ci.nsIScriptError) || m.innerWindowID !== id || m.flags & Ci.nsIScriptError.warningFlag || left-- <= 0) return;
      this.sendAsyncMessage("error", { text: m.errorMessage, source: m.sourceName || "", line: m.lineNumber });
    } };
    Services.console.registerListener(this.listener);
  }
  didDestroy() {
    if (this.listener) Services.console.unregisterListener(this.listener);
    this.listener = null;
  }
}
export class PouleyRapportParent extends JSWindowActorParent {
  receiveMessage({ data }) {
    Services.obs.notifyObservers({ wrappedJSObject: { browserId: this.browsingContext.browserId, ...data } }, "pouley-rapport-erreur");
  }
}
