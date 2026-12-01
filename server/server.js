const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config();

const app = require('./src/app');

// Connect DB + start
const PORT = process.env.PORT || 5001;
mongoose
  .connect("mongodb+srv://Saral-khatha:SEWWFf82MqYFXf8T@saral-khatha.gdyrepo.mongodb.net/database1")
  .then(() => {
    console.log('✅ MongoDB connected');
    app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  });


