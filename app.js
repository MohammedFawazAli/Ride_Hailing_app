// ---------- Shared Communication Channel ----------
const channel = new BroadcastChannel("ridehail");

// ---------- Observer Pattern ----------
class Subject {
  constructor() { this.observers = new Set(); }
  attach(o) { this.observers.add(o); }
  detach(o) { this.observers.delete(o); }
  notify(event) { for (const o of this.observers) o.update(event); }
}

// ---------- Fare Strategy Pattern ----------
class FareStrategy { calculate(ride) { throw new Error("Not implemented"); } }
class NormalFare extends FareStrategy { calculate(ride) { return 50 + 10 * Math.random(); } }
class SurgeFare extends FareStrategy { calculate(ride) { return (50 + 10 * Math.random()) * 1.5; } }
class DiscountFare extends FareStrategy { calculate(ride) { return (50 + 10 * Math.random()) * 0.8; } }

class FareStrategyFactory {
  static create(name) {
    switch (name) {
      case "surge": return new SurgeFare();
      case "discount": return new DiscountFare();
      default: return new NormalFare();
    }
  }
}

// ---------- RideRequest Subject ----------
class RideRequest extends Subject {
  constructor(id, riderInfo, pickup, dropoff, fareStrategy) {
    super();
    this.id = id;
    this.riderInfo = riderInfo;
    this.pickup = pickup;
    this.dropoff = dropoff;
    this.fareStrategy = fareStrategy;
    this.status = "CREATED";
    this.assignedDriver = null;
  }
  setStatus(status) {
    this.status = status;
    this.notify({ type: "STATUS_CHANGE", ride: this });
  }
  assignDriver(driver) {
    this.assignedDriver = driver;
    this.setStatus("ASSIGNED");
  }
  cancel(by = "rider") {
    this.status = "CANCELLED";
    this.notify({ type: "CANCELLED", by, ride: this });
  }
  calculateFare() { return this.fareStrategy.calculate(this); }
}

// ---------- Command Pattern ----------
class Command { execute() {} }

class BookRideCommand extends Command {
  constructor(pickup, dropoff, strategy) {
    super();
    this.pickup = pickup;
    this.dropoff = dropoff;
    this.strategy = strategy;
  }
  execute() {
    const id = "R" + Date.now();
    const ride = {
      id,
      pickup: this.pickup,
      dropoff: this.dropoff,
      strategy: this.strategy,
      status: "REQUESTED"
    };
    channel.postMessage({ type: "NEW_RIDE", ride });
    return ride;
  }
}

class CancelRideCommand extends Command {
  constructor(rideId) { super(); this.rideId = rideId; }
  execute() {
    channel.postMessage({ type: "CANCEL_RIDE", rideId: this.rideId });
  }
}

class AcceptRideCommand extends Command {
  constructor(rideId, driverName) { super(); this.rideId = rideId; this.driverName = driverName; }
  execute() {
    channel.postMessage({ type: "ACCEPT_RIDE", rideId: this.rideId, driverName: this.driverName });
  }
}

class DeclineRideCommand extends Command {
  constructor(rideId, driverName) { super(); this.rideId = rideId; this.driverName = driverName; }
  execute() {
    channel.postMessage({ type: "DECLINE_RIDE", rideId: this.rideId, driverName: this.driverName });
  }
}

// ---------- Rider Client ----------
class RiderClient {
  constructor(doc) {
    this.doc = doc;
    this.currentRide = null;
    this.status = doc.getElementById("status");
    this.logBox = doc.getElementById("log");

    doc.getElementById("requestRide").onclick = () => this.requestRide();
    doc.getElementById("cancelRide").onclick = () => this.cancelRide();

    channel.onmessage = (e) => this.receive(e.data);
  }

  requestRide() {
    const pickup = this.doc.getElementById("pickup").value;
    const dropoff = this.doc.getElementById("dropoff").value;
    const strategy = this.doc.getElementById("strategy").value;
    const cmd = new BookRideCommand(pickup, dropoff, strategy);
    const ride = cmd.execute();
    this.currentRide = ride;
    this.status.textContent = `Ride requested (${ride.id}) - waiting for driver...`;
    this.log(`Requested ride ${ride.id}`);
    this.doc.getElementById("cancelRide").disabled = false;
  }

  cancelRide() {
    if (!this.currentRide) return;
    const cmd = new CancelRideCommand(this.currentRide.id);
    cmd.execute();
    this.log(`Cancelled ${this.currentRide.id}`);
    this.status.textContent = "Ride cancelled.";
    this.doc.getElementById("cancelRide").disabled = true;
  }

  receive(data) {
    if (!this.currentRide) return;
    if (data.type === "ACCEPT_RIDE" && data.rideId === this.currentRide.id) {
      this.status.textContent = `Driver ${data.driverName} accepted!`;
      this.log(`Accepted by ${data.driverName}`);
    } else if (data.type === "DECLINE_RIDE" && data.rideId === this.currentRide.id) {
      this.log(`Declined by ${data.driverName}`);
      this.status.textContent = `Driver ${data.driverName} declined.`;
    } else if (data.type === "CANCEL_RIDE" && data.rideId === this.currentRide.id) {
      this.status.textContent = `Cancelled (${data.by || "system"})`;
    }
  }

  log(msg) {
    const div = document.createElement("div");
    div.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    this.logBox.prepend(div);
  }
}

// ---------- Driver Client ----------
class DriverClient {
  constructor(doc) {
    this.doc = doc;
    this.driverName = doc.getElementById("driverName").value;
    this.online = false;
    this.currentRide = null;

    this.logBox = doc.getElementById("dlog");
    this.incoming = doc.getElementById("incoming");

    doc.getElementById("goOnline").onclick = () => this.goOnline();
    doc.getElementById("goOffline").onclick = () => this.goOffline();
    doc.getElementById("accept").onclick = () => this.accept();
    doc.getElementById("decline").onclick = () => this.decline();

    channel.onmessage = (e) => this.receive(e.data);
  }

  goOnline() {
    this.online = true;
    this.log("Went online.");
  }

  goOffline() {
    this.online = false;
    this.incoming.textContent = "No request";
    this.log("Went offline.");
  }

  receive(data) {
    if (!this.online) return;
    if (data.type === "NEW_RIDE") {
      this.currentRide = data.ride;
      this.incoming.textContent = `Ride ${data.ride.id}: ${data.ride.pickup} ? ${data.ride.dropoff}`;
      this.doc.getElementById("accept").disabled = false;
      this.doc.getElementById("decline").disabled = false;
      this.log(`New ride: ${data.ride.id}`);
    }
  }

  accept() {
    if (!this.currentRide) return;
    const cmd = new AcceptRideCommand(this.currentRide.id, this.driverName);
    cmd.execute();
    this.log(`Accepted ${this.currentRide.id}`);
    this.resetButtons();
  }

  decline() {
    if (!this.currentRide) return;
    const cmd = new DeclineRideCommand(this.currentRide.id, this.driverName);
    cmd.execute();
    this.log(`Declined ${this.currentRide.id}`);
    this.resetButtons();
  }

  resetButtons() {
    this.doc.getElementById("accept").disabled = true;
    this.doc.getElementById("decline").disabled = true;
    this.incoming.textContent = "No request";
    this.currentRide = null;
  }

  log(msg) {
    const div = document.createElement("div");
    div.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    this.logBox.prepend(div);
  }
}

window.RiderClient = RiderClient;
window.DriverClient = DriverClient;
