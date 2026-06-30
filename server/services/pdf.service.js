const fs = require('fs');
const pdfParse = require('pdf-parse');

const parsePDF = async (filePath) => {
  try {
    const dataBuffer = fs.readFileSync(filePath);
    const data = await pdfParse(dataBuffer);
    return data.text;
  } catch (error) {
    console.error("Error parsing PDF:", error);
    throw new Error('Failed to parse PDF document: ' + error.message);
  }
};

module.exports = {
  parsePDF
};
