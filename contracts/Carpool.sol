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

    event TripCreated(
        uint256 indexed tripId,
        address indexed driver,
        string route,
        uint64 departure,
        uint256 price,
        uint8 seats
    );
    event SeatBooked(uint256 indexed tripId, address indexed passenger);
    event SeatCancelled(uint256 indexed tripId, address indexed passenger, uint256 refund, uint256 fee);
    event TripCancelled(uint256 indexed tripId);
    event SeatRefunded(uint256 indexed tripId, address indexed passenger, uint256 amount);
    event RidePaid(uint256 indexed tripId, address indexed passenger, bool byDriverClaim);
    event ProblemReported(uint256 indexed tripId, address indexed passenger);
    event ProblemResolved(uint256 indexed tripId, address indexed passenger, bool refunded);
    event Withdrawn(address indexed account, uint256 amount);

    constructor(address platformAddress) {
        require(platformAddress != address(0), "Zero platform");
        platform = platformAddress;
    }

    function createTrip(
        string calldata route,
        uint64 departure,
        uint256 price,
        uint8 seats
    ) external returns (uint256 tripId) {
        require(msg.sender != platform, "Platform cannot drive");
        require(bytes(route).length > 0, "Route must be 1-64 bytes");
        require(bytes(route).length <= 64, "Route must be 1-64 bytes");
        require(departure > block.timestamp, "Departure must be in the future");
        require(price > 0, "Zero price");
        require(seats > 0 && seats <= 8, "Seats must be 1-8");

        tripCount += 1;
        tripId = tripCount;
        trips[tripId] = Trip(msg.sender, route, departure, price, seats, 0, false);

        emit TripCreated(tripId, msg.sender, route, departure, price, seats);
    }

    function book(uint256 tripId) external payable {
        Trip storage trip = getTrip(tripId);

        require(!trip.cancelled, "Trip cancelled");
        require(block.timestamp < trip.departure, "Trip already departed");
        require(trip.taken < trip.seats, "No free seats");
        require(msg.sender != trip.driver, "Driver and platform cannot book");
        require(msg.sender != platform, "Driver and platform cannot book");
        require(seat[tripId][msg.sender] == Seat.None, "Already booked once");
        require(msg.value == trip.price, "Pay exactly the seat price");

        trip.taken += 1;
        seat[tripId][msg.sender] = Seat.Booked;
        passengers[tripId].push(msg.sender);

        emit SeatBooked(tripId, msg.sender);
    }

    function cancelSeat(uint256 tripId) external {
        Trip storage trip = getTrip(tripId);

        require(seat[tripId][msg.sender] == Seat.Booked, "No active booking");
        require(block.timestamp < trip.departure, "Trip already departed");

        uint256 fee = 0;
        if (block.timestamp + FREE_CANCEL > trip.departure) {
            fee = trip.price * LATE_FEE / 100;
        }
        uint256 refund = trip.price - fee;

        trip.taken -= 1;
        seat[tripId][msg.sender] = Seat.Cancelled;
        removePassenger(tripId, msg.sender);

        balance[msg.sender] += refund;
        balance[trip.driver] += fee;

        emit SeatCancelled(tripId, msg.sender, refund, fee);
    }

    function cancelTrip(uint256 tripId) external {
        Trip storage trip = getTrip(tripId);

        require(msg.sender == trip.driver, "Only driver");
        require(!trip.cancelled, "Trip cancelled");
        require(block.timestamp < trip.departure, "Trip already departed");

        trip.cancelled = true;

        address[] storage list = passengers[tripId];
        for (uint256 i = 0; i < list.length; i++) {
            address passenger = list[i];

            if (seat[tripId][passenger] == Seat.Booked) {
                seat[tripId][passenger] = Seat.Refunded;
                balance[passenger] += trip.price;
                emit SeatRefunded(tripId, passenger, trip.price);
            }
        }

        emit TripCancelled(tripId);
    }

    function confirmRide(uint256 tripId) external {
        Trip storage trip = getTrip(tripId);

        require(seat[tripId][msg.sender] == Seat.Booked, "No active booking");
        require(block.timestamp >= trip.departure, "Trip has not departed");

        payDriver(tripId, trip, msg.sender, false);
    }

    function claimPayment(uint256 tripId, address passenger) external {
        Trip storage trip = getTrip(tripId);

        require(msg.sender == trip.driver, "Only driver");
        require(seat[tripId][passenger] == Seat.Booked, "No active booking");
        require(block.timestamp > trip.departure + REVIEW, "Passenger can still respond");

        payDriver(tripId, trip, passenger, true);
    }

    function reportProblem(uint256 tripId) external {
        Trip storage trip = getTrip(tripId);

        require(seat[tripId][msg.sender] == Seat.Booked, "No active booking");
        require(block.timestamp >= trip.departure, "Trip has not departed");
        require(block.timestamp <= trip.departure + REVIEW, "Review period is over");

        seat[tripId][msg.sender] = Seat.Disputed;

        emit ProblemReported(tripId, msg.sender);
    }

    function resolve(uint256 tripId, address passenger, bool refund) external {
        Trip storage trip = getTrip(tripId);

        require(msg.sender == platform, "Only platform");
        require(seat[tripId][passenger] == Seat.Disputed, "No open problem");

        if (refund) {
            seat[tripId][passenger] = Seat.Refunded;
            balance[passenger] += trip.price;
        } else {
            seat[tripId][passenger] = Seat.Paid;
            balance[trip.driver] += trip.price;
        }

        emit ProblemResolved(tripId, passenger, refund);
    }

    function withdraw() external {
        uint256 amount = balance[msg.sender];
        require(amount > 0, "Nothing to withdraw");

        balance[msg.sender] = 0;

        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "Transfer failed");

        emit Withdrawn(msg.sender, amount);
    }

    function getPassengers(uint256 tripId) external view returns (address[] memory) {
        return passengers[tripId];
    }

    function getTrip(uint256 tripId) private view returns (Trip storage trip) {
        trip = trips[tripId];
        require(trip.driver != address(0), "Unknown trip");
    }

    function payDriver(uint256 tripId, Trip storage trip, address passenger, bool byDriverClaim) private {
        seat[tripId][passenger] = Seat.Paid;
        balance[trip.driver] += trip.price;

        emit RidePaid(tripId, passenger, byDriverClaim);
    }

    function removePassenger(uint256 tripId, address passenger) private {
        address[] storage list = passengers[tripId];

        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == passenger) {
                list[i] = list[list.length - 1];
                list.pop();
                return;
            }
        }
    }
}
