// Water Drops
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Water Drops","shape":"cone","seconds":16,"base":"#01030b","layers":[{"type":"splash","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#0a5cff","b":"#ffffff","c":"#bfe9ff"},"p":{"level":4,"drops":4,"splash":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
