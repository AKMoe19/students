const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const User = require('./models/User'); // သင့် User model path ကို ပြန်စစ်ပါ

// သင်ပေးထားတဲ့ Cloud URI ကို အသုံးပြုထားပါတယ်
const mongoURI = "mongodb+srv://moewe227_db_user:AkM2019MM@akm.8atakgr.mongodb.net/studentDB?retryWrites=true&w=majority";

async function createAdmin() {
    try {
        console.log("Connecting to MongoDB Atlas...");
        await mongoose.connect(mongoURI);
        console.log("Connected Successfully!");

        // ရှိပြီးသား အဟောင်းကို အရင်စစ်မယ်
        const adminExist = await User.findOne({ username: 'AkM' });
        if (adminExist) {
            console.log("Admin 'admin' already exists in Cloud Database.");
            process.exit();
        }

        const hashedPassword = await bcrypt.hash('Admin123', 10);

        const newAdmin = new User({
            username: 'AkM',
            password: hashedPassword,
            fullName: 'Aung Kyaw Moe',
            role: 'Admin',
            profilePic: '/uploads/profiles/default-admin.png',
            isActive: true
        });

        const result = await newAdmin.save();
        console.log("-----------------------------------------");
        console.log("SUCCESS: Admin created in MongoDB Atlas!");
        console.log("Admin ID:", result._id);
        console.log("-----------------------------------------");

    } catch (err) {
        console.error("Connection Error:", err.message);
    } finally {
        await mongoose.disconnect();
        process.exit();
    }
}

createAdmin();