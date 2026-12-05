// One light: which one it is on the string (index) and where it sits (x, y, z).
//
// This file is LED Studio's own. The names are the ones effect scripts of this kind are written against.

function Led(index) {
  this.index = index;
  this.x = 0;
  this.y = 0;
  this.z = 0;
  this.color = Color.blackColor();
}
