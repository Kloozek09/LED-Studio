// Lagoon
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Lagoon","shape":"cone","seconds":24,"base":"#001a2a","layers":[{"type":"caustics","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#d0fff6","b":"#0a8aa0"},"p":{"scale":3,"speed":2,"sharp":4}},{"type":"wave","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"add","colors":{"a":"#ffffff"},"p":{"waves":2,"height":4,"level":8,"thick":3,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
