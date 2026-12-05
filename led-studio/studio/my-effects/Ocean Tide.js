// Ocean Tide
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Ocean Tide","shape":"cone","seconds":16,"base":"#01122e","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0a4aa0","b":"#06d0c0"},"p":{"scale":2,"speed":2,"contrast":3}},{"type":"wave","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#7af0ff"},"p":{"waves":2,"height":5,"level":6,"thick":5,"speed":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
