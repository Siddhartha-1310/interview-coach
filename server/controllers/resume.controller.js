const Resume = require('../models/Resume');
const pdfService = require('../services/pdf.service');
const fs = require('fs');

const uploadResume = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded or invalid file type. Only PDFs are allowed.' });
    }

    const userId = req.user.userId;
    const filePath = req.file.path;
    const originalName = req.file.originalname;

    // Extract text from PDF
    const extractedText = await pdfService.parsePDF(filePath);

    // Save to database
    const newResume = new Resume({
      userId,
      originalName,
      extractedText
    });

    await newResume.save();

    res.status(201).json({
      message: 'Resume uploaded and parsed successfully',
      resume: {
        id: newResume._id,
        originalName: newResume.originalName
      }
    });

  } catch (error) {
    console.error('Resume upload error:', error);
    res.status(500).json({ message: 'Server error during resume upload' });
  }
};

const getLatestResume = async (req, res) => {
  try {
    const userId = req.user.userId;
    const resume = await Resume.findOne({ userId }).sort({ uploadedAt: -1 });
    
    if (!resume) {
      return res.status(200).json({ resume: null });
    }
    
    res.status(200).json({
      resume: {
        id: resume._id,
        originalName: resume.originalName,
        uploadedAt: resume.uploadedAt
      }
    });
  } catch (error) {
    console.error('Get Latest Resume Error:', error);
    res.status(500).json({ message: 'Server error while fetching latest resume' });
  }
};

module.exports = {
  uploadResume,
  getLatestResume
};
