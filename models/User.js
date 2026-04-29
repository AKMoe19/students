const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    
    role: { 
        type: String, 
        enum: ['Admin', 'Trainer', 'Staff', 'Student'], 
        default: 'Student' 
    },

    fullName: { type: String, required: true },
    profilePic: { type: String, default: '/uploads/profiles/default-admin.png' },
    isActive: { type: Boolean, default: true }
});

module.exports = mongoose.model('User', userSchema);