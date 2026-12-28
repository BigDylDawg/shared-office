// Which version of the office this is. git fills it in when ./manage deploy sends the code (see .gitattributes).
// Anywhere else, such as in the demo, the line stays as it is, and then the hub doesn't know.
export const COMMIT = '$Format:%H$';
