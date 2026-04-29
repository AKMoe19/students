const mongoose = require('mongoose');

const classroomSchema = new mongoose.Schema({
    roomName: { type: String, required: true }, // Class Name (e.g., Wed-Thu)
    roomType: { type: String, default: 'Theory' }, // Type (e.g., Theory, Lab, Online)
    courseName: { type: String, required: true }, // Course (e.g., Computer Basic, Web Design)
    capacity: { type: Number, required: true },
    startDate: Date,
    endDate: Date,
    trainer: { type: String, default: 'Admin' },
    status: { type: String, default: 'Available' }
}, { timestamps: true });

module.exports = mongoose.model('Classroom', classroomSchema);