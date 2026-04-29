const mongoose = require('mongoose');

const studentSchema = new mongoose.Schema({
    // Student ID (e.g., STU-2026001)
    studentId: { 
        type: String, 
        unique: true,
        required: true 
    }, 
    name: { type: String, required: true },
    fatherName: String, // Form အသစ်အတွက် ထပ်တိုး
    phone: { type: String, required: true },
    emergencyPhone: String, // Form ထဲက emergencyPhone နဲ့ ကိုက်ညီအောင် ပြင်ထားသည်
    email: { type: String, required: true, unique: true },

    // --- Login & Account Security Section ---
    password: { 
        type: String 
    }, // Signup လုပ်သည့်အခါ Hash လုပ်ထားသော password သိမ်းရန်
    hasAccount: { 
        type: Boolean, 
        default: false 
    }, // အကောင့်ဖွင့်ပြီး/မပြီး ခွဲခြားရန်
    role: { 
        type: String, 
        default: 'Student' 
    }, // Login ဝင်ချိန်တွင် Student role သတ်မှတ်ရန်

    age: Number,
    gender: String,
    nrc: String,
    address: String, // Form အသစ်အတွက် ထပ်တိုး
    
    // Enrollment Details
    course: String, // Form ထဲက select name="courseName" နဲ့ ကိုက်ညီရန်
    classroomId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Classroom',
        required: true 
    },
    
    // Financial Details
    courseFee: { type: Number, required: true },
    paidAmount: { type: Number, default: 0 },
    
    // Additional Info
    startDate: Date,
    photo: { type: String, default: 'default.png' }, 
    status: { 
        type: String, 
        enum: ['Pending', 'Active', 'Completed'], 
        default: 'Active' 
    },
    createdBy: { 
        type: String, 
        default: 'Admin' // စာရင်းသွင်းတဲ့ Admin/Staff နာမည် သိမ်းရန်
    },
    createdAt: { 
        type: Date, 
        default: Date.now // Report များတွင် အသုံးပြုရန်
    },
    
    enrolledDate: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Student', studentSchema);