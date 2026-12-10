// Candlelit Tree
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Candlelit Tree","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-candlelit-tree","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffb43c","b":"#0a3a12"},"p":{"candles":44,"breeze":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
