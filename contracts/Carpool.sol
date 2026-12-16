// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

contract Carpool {
    enum Seat { None, Booked, Cancelled, Paid, Refunded, Disputed }

    struct Trip {
        address driver;
        string route;
        uint64 departure;
        uint256 price;
        uint8 seats;
        uint8 taken;
        bool cancelled;
    }

    uint256 public constant FREE_CANCEL = 24 hours;
    uint256 public constant LATE_FEE = 50;
    uint256 public constant REVIEW = 24 hours;

    address public immutable platform;
    uint256 public tripCount;
    mapping(uint256 => Trip) public trips;
    mapping(uint256 => address[]) private passengers;
    mapping(uint256 => mapping(address => Seat)) public seat;
    mapping(address => uint256) public balance;

    event TripCreated(uint256 indexed tripId, address indexed driver, string route, uint64 departure, uint256 price, uint8 seats);
    event SeatBooked(uint256 indexed tripId, address indexed passenger);
    event SeatCancelled(uint256 indexed tripId, address indexed passenger, uint256 refund, uint256 fee);
    event TripCancelled(uint256 indexed tripId);
    event SeatRefunded(uint256 indexed tripId, address indexed passenger, uint256 amount);
    event RidePaid(uint256 indexed tripId, address indexed passenger, bool byDriverClaim);
    event ProblemReported(uint256 indexed tripId, address indexed passenger);
    event ProblemResolved(uint256 indexed tripId, address indexed passenger, bool refunded);
    event Withdrawn(address indexed account, uint256 amount);

    constructor(address platform_) {
        require(platform_ != address(0), "Zero platform");
        platform = platform_;
    }

    function createTrip(string calldata route, uint64 departure, uint256 price, uint8 seats) external returns (uint256 id) {
        require(msg.sender != platform, "Platform cannot drive");
        require(bytes(route).length > 0 && bytes(route).length <= 64, "Route must be 1-64 bytes");
        require(departure > block.timestamp, "Departure must be in the future");
        require(price > 0, "Zero price");
        require(seats > 0 && seats <= 8, "Seats must be 1-8");

        id = ++tripCount;
        trips[id] = Trip(msg.sender, route, departure, price, seats, 0, false);
        emit TripCreated(id, msg.sender, route, departure, price, seats);
    }

    function book(uint256 id) external payable {
        Trip storage t = _trip(id);
        require(!t.cancelled, "Trip cancelled");
        require(block.timestamp < t.departure, "Trip already departed");
        require(t.taken < t.seats, "No free seats");
        require(msg.sender != t.driver && msg.sender != platform, "Driver and platform cannot book");
        require(seat[id][msg.sender] == Seat.None, "Already booked once");
        require(msg.value == t.price, "Pay exactly the seat price");

        t.taken += 1;
        seat[id][msg.sender] = Seat.Booked;
        passengers[id].push(msg.sender);
        emit SeatBooked(id, msg.sender);
    }

    function cancelSeat(uint256 id) external {
        Trip storage t = _trip(id);
        require(seat[id][msg.sender] == Seat.Booked, "No active booking");
        require(block.timestamp < t.departure, "Trip already departed");

        uint256 fee = block.timestamp + FREE_CANCEL <= t.departure ? 0 : t.price * LATE_FEE / 100;
        t.taken -= 1;
        seat[id][msg.sender] = Seat.Cancelled;

        address[] storage list = passengers[id];
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == msg.sender) {
                list[i] = list[list.length - 1];
                list.pop();
                break;
            }
        }

        balance[msg.sender] += t.price - fee;
        balance[t.driver] += fee;
        emit SeatCancelled(id, msg.sender, t.price - fee, fee);
    }

    function cancelTrip(uint256 id) external {
        Trip storage t = _trip(id);
        require(msg.sender == t.driver, "Only driver");
        require(!t.cancelled, "Trip cancelled");
        require(block.timestamp < t.departure, "Trip already departed");

        t.cancelled = true;
        for (uint256 i = 0; i < passengers[id].length; i++) {
            address p = passengers[id][i];
            if (seat[id][p] == Seat.Booked) {
                seat[id][p] = Seat.Refunded;
                balance[p] += t.price;
                emit SeatRefunded(id, p, t.price);
            }
        }
        emit TripCancelled(id);
    }

    function confirmRide(uint256 id) external {
        Trip storage t = _trip(id);
        require(seat[id][msg.sender] == Seat.Booked, "No active booking");
        require(block.timestamp >= t.departure, "Trip has not departed");

        _pay(id, t, msg.sender, false);
    }

    function claimPayment(uint256 id, address passenger) external {
        Trip storage t = _trip(id);
        require(msg.sender == t.driver, "Only driver");
        require(seat[id][passenger] == Seat.Booked, "No active booking");
        require(block.timestamp > t.departure + REVIEW, "Passenger can still respond");

        _pay(id, t, passenger, true);
    }

    function reportProblem(uint256 id) external {
        Trip storage t = _trip(id);
        require(seat[id][msg.sender] == Seat.Booked, "No active booking");
        require(block.timestamp >= t.departure, "Trip has not departed");
        require(block.timestamp <= t.departure + REVIEW, "Review period is over");

        seat[id][msg.sender] = Seat.Disputed;
        emit ProblemReported(id, msg.sender);
    }

    function resolve(uint256 id, address passenger, bool refund) external {
        Trip storage t = _trip(id);
        require(msg.sender == platform, "Only platform");
        require(seat[id][passenger] == Seat.Disputed, "No open problem");

        if (refund) {
            seat[id][passenger] = Seat.Refunded;
            balance[passenger] += t.price;
        } else {
            seat[id][passenger] = Seat.Paid;
            balance[t.driver] += t.price;
        }
        emit ProblemResolved(id, passenger, refund);
    }

    function withdraw() external {
        uint256 amount = balance[msg.sender];
        require(amount > 0, "Nothing to withdraw");

        balance[msg.sender] = 0;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "Transfer failed");
        emit Withdrawn(msg.sender, amount);
    }

    function getPassengers(uint256 id) external view returns (address[] memory) {
        return passengers[id];
    }

    function _trip(uint256 id) private view returns (Trip storage t) {
        t = trips[id];
        require(t.driver != address(0), "Unknown trip");
    }

    function _pay(uint256 id, Trip storage t, address passenger, bool byDriverClaim) private {
        seat[id][passenger] = Seat.Paid;
        balance[t.driver] += t.price;
        emit RidePaid(id, passenger, byDriverClaim);
    }
}
