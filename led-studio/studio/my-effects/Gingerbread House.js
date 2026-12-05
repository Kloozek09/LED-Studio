// Gingerbread House
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Gingerbread House","shape":"cone","seconds":16,"base":"#2a1206","layers":[{"type":"tricolor","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#7a4a1c","b":"#fff4e6","c":"#a8642a"},"p":{"way":0,"repeat":2,"soft":1,"speed":1}},{"type":"bulbs","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff3a5c","b":"#3ae07a","c":"#ffd21a","d":"#3aa0ff"},"p":{"every":7,"twinkle":2,"march":true}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
