const dotenv = require("dotenv");
dotenv.config();
const express = require("express");
const cors = require("cors");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);

const {
  MongoClient,
  ServerApiVersion,
  ObjectId,
  ChangeStream,
} = require("mongodb");

var admin = require("firebase-admin");
//  decode token
var serviceAccount = require("./assignment-12.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.USER_DB}:${process.env.PASS_DB}@cluster0.vn802kt.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;
// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

// middleware/auth.js
const verifyFirebaseToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).send("Unauthorized");
  }

  const idToken = authHeader.split(" ")[1];

  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    req.firebaseUser = decodedToken;
    next();
  } catch (error) {
    res.status(401).send("Unauthorized");
  }
};

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();

    const db = client.db("db_name");
    const bloodCollection = db.collection("blood");

    const donorCollection = db.collection("donors");
    //
    const verifyAdmin = async (req, res, next) => {
      const donor = await donorCollection.findOne({
        email: req.firebaseUser.email,
      });

      if (donor.role === "admin") {
        next();
      } else {
        res.status(403).send({ msg: "unauthorized" });
      }
    };
    //
    app.post("/add-food", async (req, res) => {
      const data = req.body;
      const result = await bloodCollection.insertOne(data);
      res.send(result);
    });

    // //blood 
    app.post("/add-donor", async (req, res) => {
      const donorData = req.body;
      const find_result = await donorCollection.findOne({
        email: donorData.email,
      });
      if (find_result) {
        donorCollection.updateOne(
          { email: donorData.email },
          {
            $inc: { loginCount: 1 },
          }
        );
        res.send({ msg: "donor already exist" });
      } else {
        const result = await donorCollection.insertOne(donorData);
        res.send(result);
      }
    });

    //
    app.get("/get-donor-role", verifyFirebaseToken, async (req, res) => {
      console.log(req.firebaseUser);
      const donor = await donorCollection.findOne({
        email: req.firebaseUser.email,
      });
      res.send({ msg: "ok", role: donor.role });
    });

    //
    app.get(
      "/get-donors",
      verifyFirebaseToken,
      verifyAdmin,
      async (req, res) => {
        const donors = await donorCollection
          .find({ email: { $ne: req.firebaseUser.email } })
          .toArray();
        res.send(donors);
      }
    );
    //

    app.patch(
      "/update-role",
      verifyFirebaseToken,
      verifyAdmin,
      async (req, res) => {
        const { email, role } = req.body;
        const result = await donorCollection.updateOne(
          { email: email },
          {
            $set: { role },
          }
        );
        res.send(result);
      }
    );

   app.patch("/update-profile", async (req, res) => {
  try {
    const { email, photoUrl, name } = req.body;

    if (!email) {
      return res.status(400).send({ message: "Email is required" });
    }

    const result = await donorCollection.updateOne(
      { email: email }, // filter by email
      {
        $set: {
          photoURL: photoUrl, // Ensure your MongoDB has this field as photoURL
          displayName: name,  // Or use name if that's what your schema has
        },
      }
    );

    res.send(result);
  } catch (error) {
    console.error("Profile update failed:", error);
    res.status(500).send({ message: "Internal server error" });
  }
});

    //
    app.get("/admin-dashboard-stats", async (req, res) => {
      const userCount = await donorCollection.countDocuments();
      const requestCount = await bloodCollection.countDocuments({
        status: "request",
      });
      const fundingCount = await donorCollection.countDocuments();
      res.send({
        totalUsers: userCount,
        totalFunding: fundingCount,
        totalRequests: requestCount,
      });
    });
    //
app.post("/create-payment-intent", async (req, res) => {
  const { amount } = req.body; // amount in cents (e.g., 1000 = $10)

  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amount*100,
      currency: "usd",
      payment_method_types: ["card"],
    });

    res.send({
      clientSecret: paymentIntent.client_secret,
    });
  } catch (error) {
    res.status(500).send({ error: error.message });
  }
});
    // 
    app.get("/add-food/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await bloodCollection.findOne(query);
      res.send(result);
    });

    app.get("/available-food", async (req, res) => {
      const data = await bloodCollection
        .find({ status: "available" })
        .toArray();
      res.send(data);
    });

    app.get("/feature-food", async (req, res) => {
      const data = await bloodCollection
        .find({ status: "available" })
        .sort({ date: 1 })
        .limit(6)
        .toArray();
      res.send(data);
    });

    app.get("/my-food", verifyFirebaseToken, async (req, res) => {
      const query = { ownerEmail: req.firebaseUser.email };
      const data = await bloodCollection.find(query).toArray();
      res.send(data);
    });

    app.get("/details/:id", async (req, res) => {
      const query = { _id: new ObjectId(req.params.id) };
      const data = await bloodCollection.findOne(query);
      res.send(data);
    });

    app.get("/request", verifyFirebaseToken, async (req, res) => {
      const email = req.firebaseUser.email;
      const query = { status: "requested", requestedBy: email };
      const requestedFoods = await bloodCollection.find(query).toArray();
      res.send(requestedFoods);
    });

    app.put("/add-food/:id", async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const options = { upsert: true };
      const updatedFood = req.body;
      const updatedDoc = {
        $set: updatedFood,
      };

      const result = await bloodCollection.updateOne(
        filter,
        updatedDoc,
        options
      );
      res.send(result);
    });

    app.patch("/request/:id", verifyFirebaseToken, async (req, res) => {
      const query = { _id: new ObjectId(req.params.id) };
      const {donationAmount}=req.body
      const data = await bloodCollection.updateOne(query, {
        $set: {
          status: "requested",
          requestedBy: req.firebaseUser.email,donationAmount
        },
      });
      res.send(data);
    });

    app.delete("/add-food/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await bloodCollection.deleteOne(query);
      res.send(result);
    });

    // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    // console.log(
    //   "Pinged your deployment. You successfully connected to MongoDB!"
    // );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", async (req, res) => {
  console.log("done");
  console.log(req.firebaseUser);
  res.send({ msg: "hello" });
});

app.listen(PORT, () => {
  console.log(`Server is listening on port ${PORT}`);
});
