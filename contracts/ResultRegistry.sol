// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title ResultRegistry
 * @dev Stores and verifies academic result hashes on Base blockchain
 * @notice This contract ensures result integrity and prevents tampering
 */
contract ResultRegistry is AccessControl, ReentrancyGuard, Pausable {
    // Role definitions
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    bytes32 public constant REGISTRAR_ROLE = keccak256("REGISTRAR_ROLE");

    // Structs
    struct Result {
        bytes32 resultHash;      // SHA-256 hash of result data
        uint256 timestamp;       // When result was recorded
        string semester;         // e.g., "2024/2025-1"
        address recordedBy;      // Who recorded this result
        bool exists;             // Flag to check existence
    }

    struct AttendanceSummary {
        uint8 percentage;        // Attendance percentage (0-100)
        uint256 timestamp;       // When recorded
        bytes32 summaryHash;     // Hash of detailed attendance data
        bool exists;
    }

    // Mappings
    // studentId => courseCode => semester => Result
    mapping(string => mapping(string => mapping(string => Result))) private results;
    
    // studentId => courseCode => semester => AttendanceSummary
    mapping(string => mapping(string => mapping(string => AttendanceSummary))) private attendance;
    
    // Track all students for enumeration
    mapping(string => bool) private registeredStudents;
    string[] private studentList;

    // Events
    event ResultStored(
        string indexed studentId,
        string indexed courseCode,
        string semester,
        bytes32 resultHash,
        address indexed recordedBy,
        uint256 timestamp
    );

    event ResultBatchStored(
        uint256 count,
        address indexed recordedBy,
        uint256 timestamp
    );

    event AttendanceRecorded(
        string indexed studentId,
        string indexed courseCode,
        string semester,
        uint8 percentage,
        uint256 timestamp
    );

    event StudentRegistered(
        string indexed studentId,
        uint256 timestamp
    );

    // Errors
    error ResultAlreadyExists(string studentId, string courseCode, string semester);
    error ResultNotFound(string studentId, string courseCode, string semester);
    error InvalidAttendancePercentage(uint8 percentage);
    error EmptyBatchData();
    error BatchDataMismatch();

    /**
     * @dev Constructor - sets up roles
     * @param _admin Address of the admin
     */
    constructor(address _admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(ADMIN_ROLE, _admin);
        _grantRole(REGISTRAR_ROLE, _admin);
    }

    /**
     * @dev Store a single result hash
     * @param _studentId Student matriculation number
     * @param _courseCode Course code (e.g., "CSC301")
     * @param _semester Semester identifier
     * @param _resultHash SHA-256 hash of result data
     */
    function storeResultHash(
        string calldata _studentId,
        string calldata _courseCode,
        string calldata _semester,
        bytes32 _resultHash
    ) external onlyRole(REGISTRAR_ROLE) whenNotPaused nonReentrant {
        if (results[_studentId][_courseCode][_semester].exists) {
            revert ResultAlreadyExists(_studentId, _courseCode, _semester);
        }

        results[_studentId][_courseCode][_semester] = Result({
            resultHash: _resultHash,
            timestamp: block.timestamp,
            semester: _semester,
            recordedBy: msg.sender,
            exists: true
        });

        // Register student if not already registered
        if (!registeredStudents[_studentId]) {
            registeredStudents[_studentId] = true;
            studentList.push(_studentId);
            emit StudentRegistered(_studentId, block.timestamp);
        }

        emit ResultStored(
            _studentId,
            _courseCode,
            _semester,
            _resultHash,
            msg.sender,
            block.timestamp
        );
    }

    /**
     * @dev Batch store multiple result hashes (gas-efficient)
     * @param _studentIds Array of student IDs
     * @param _courseCodes Array of course codes
     * @param _semesters Array of semesters
     * @param _resultHashes Array of result hashes
     */
    function batchStoreResults(
        string[] calldata _studentIds,
        string[] calldata _courseCodes,
        string[] calldata _semesters,
        bytes32[] calldata _resultHashes
    ) external onlyRole(REGISTRAR_ROLE) whenNotPaused nonReentrant {
        uint256 length = _studentIds.length;
        
        if (length == 0) revert EmptyBatchData();
        if (
            length != _courseCodes.length ||
            length != _semesters.length ||
            length != _resultHashes.length
        ) {
            revert BatchDataMismatch();
        }

        for (uint256 i = 0; i < length; i++) {
            if (!results[_studentIds[i]][_courseCodes[i]][_semesters[i]].exists) {
                results[_studentIds[i]][_courseCodes[i]][_semesters[i]] = Result({
                    resultHash: _resultHashes[i],
                    timestamp: block.timestamp,
                    semester: _semesters[i],
                    recordedBy: msg.sender,
                    exists: true
                });

                // Register student if needed
                if (!registeredStudents[_studentIds[i]]) {
                    registeredStudents[_studentIds[i]] = true;
                    studentList.push(_studentIds[i]);
                    emit StudentRegistered(_studentIds[i], block.timestamp);
                }

                emit ResultStored(
                    _studentIds[i],
                    _courseCodes[i],
                    _semesters[i],
                    _resultHashes[i],
                    msg.sender,
                    block.timestamp
                );
            }
        }

        emit ResultBatchStored(length, msg.sender, block.timestamp);
    }

    /**
     * @dev Record attendance summary for a student
     * @param _studentId Student matriculation number
     * @param _courseCode Course code
     * @param _semester Semester identifier
     * @param _percentage Attendance percentage (0-100)
     * @param _summaryHash Hash of detailed attendance data
     */
    function recordAttendance(
        string calldata _studentId,
        string calldata _courseCode,
        string calldata _semester,
        uint8 _percentage,
        bytes32 _summaryHash
    ) external onlyRole(REGISTRAR_ROLE) whenNotPaused {
        if (_percentage > 100) revert InvalidAttendancePercentage(_percentage);

        attendance[_studentId][_courseCode][_semester] = AttendanceSummary({
            percentage: _percentage,
            timestamp: block.timestamp,
            summaryHash: _summaryHash,
            exists: true
        });

        emit AttendanceRecorded(
            _studentId,
            _courseCode,
            _semester,
            _percentage,
            block.timestamp
        );
    }

    /**
     * @dev Verify a result exists and return its data
     * @param _studentId Student matriculation number
     * @param _courseCode Course code
     * @param _semester Semester identifier
     * @return resultHash The stored hash
     * @return timestamp When it was recorded
     * @return recordedBy Who recorded it
     */
    function verifyResult(
        string calldata _studentId,
        string calldata _courseCode,
        string calldata _semester
    ) external view returns (bytes32 resultHash, uint256 timestamp, address recordedBy) {
        Result memory result = results[_studentId][_courseCode][_semester];
        
        if (!result.exists) {
            revert ResultNotFound(_studentId, _courseCode, _semester);
        }

        return (result.resultHash, result.timestamp, result.recordedBy);
    }

    /**
     * @dev Get attendance data for a student
     * @param _studentId Student matriculation number
     * @param _courseCode Course code
     * @param _semester Semester identifier
     * @return percentage Attendance percentage
     * @return timestamp When recorded
     * @return summaryHash Hash of detailed data
     */
    function getAttendance(
        string calldata _studentId,
        string calldata _courseCode,
        string calldata _semester
    ) external view returns (uint8 percentage, uint256 timestamp, bytes32 summaryHash) {
        AttendanceSummary memory record = attendance[_studentId][_courseCode][_semester];
        
        if (!record.exists) {
            return (0, 0, bytes32(0));
        }

        return (record.percentage, record.timestamp, record.summaryHash);
    }

    /**
     * @dev Check if a result exists
     * @param _studentId Student matriculation number
     * @param _courseCode Course code
     * @param _semester Semester identifier
     * @return exists True if result exists
     */
    function resultExists(
        string calldata _studentId,
        string calldata _courseCode,
        string calldata _semester
    ) external view returns (bool) {
        return results[_studentId][_courseCode][_semester].exists;
    }

    /**
     * @dev Get total number of registered students
     * @return count Total students
     */
    function getTotalStudents() external view returns (uint256) {
        return studentList.length;
    }

    /**
     * @dev Get student ID by index
     * @param _index Index in student list
     * @return studentId The student ID
     */
    function getStudentByIndex(uint256 _index) external view returns (string memory) {
        require(_index < studentList.length, "Index out of bounds");
        return studentList[_index];
    }

    /**
     * @dev Grant registrar role to an address
     * @param _account Address to grant role to
     */
    function grantRegistrarRole(address _account) external onlyRole(ADMIN_ROLE) {
        grantRole(REGISTRAR_ROLE, _account);
    }

    /**
     * @dev Revoke registrar role from an address
     * @param _account Address to revoke role from
     */
    function revokeRegistrarRole(address _account) external onlyRole(ADMIN_ROLE) {
        revokeRole(REGISTRAR_ROLE, _account);
    }

    /**
     * @dev Pause contract (emergency)
     */
    function pause() external onlyRole(ADMIN_ROLE) {
        _pause();
    }

    /**
     * @dev Unpause contract
     */
    function unpause() external onlyRole(ADMIN_ROLE) {
        _unpause();
    }
}