// Christmas Jumper
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Christmas Jumper","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-christmas-jumper","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#c8101e","b":"#fff6ec"},"p":{"stitch":5,"scroll":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
