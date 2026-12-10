// Mirror Ball
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Mirror Ball","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-mirror-ball","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#3a20ff"},"p":{"spots":8,"speed":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
