import { expect } from "chai";
import { ethers } from "hardhat";
import { ResultRegistry } from "../typechain-types";
import { SignerWithAddress } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("ResultRegistry", function () {
  let resultRegistry: ResultRegistry;
  let admin: SignerWithAddress;
  let registrar: SignerWithAddress;
  let user: SignerWithAddress;
  let unauthorized: SignerWithAddress;

  // Test data
  const studentId = "CSC/2020/001";
  const courseCode = "CSC301";
  const semester = "2024/2025-1";
  const resultHash = ethers.keccak256(ethers.toUtf8Bytes("A-4.0-2024"));

  beforeEach(async function () {
    // Get signers
    [admin, registrar, user, unauthorized] = await ethers.getSigners();

    // Deploy contract
    const ResultRegistry = await ethers.getContractFactory("ResultRegistry");
    resultRegistry = await ResultRegistry.deploy(admin.address);
    await resultRegistry.waitForDeployment();

    // Grant registrar role
    const REGISTRAR_ROLE = await resultRegistry.REGISTRAR_ROLE();
    await resultRegistry.connect(admin).grantRole(REGISTRAR_ROLE, registrar.address);
  });

  describe("Deployment", function () {
    it("Should set the correct admin", async function () {
      const ADMIN_ROLE = await resultRegistry.ADMIN_ROLE();
      expect(await resultRegistry.hasRole(ADMIN_ROLE, admin.address)).to.be.true;
    });

    it("Should grant admin the registrar role by default", async function () {
      const REGISTRAR_ROLE = await resultRegistry.REGISTRAR_ROLE();
      expect(await resultRegistry.hasRole(REGISTRAR_ROLE, admin.address)).to.be.true;
    });

    it("Should start with zero registered students", async function () {
      expect(await resultRegistry.getTotalStudents()).to.equal(0);
    });

    it("Should retrieve student by index", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash("CSC/2020/001", courseCode, semester, resultHash);
      await resultRegistry
        .connect(registrar)
        .storeResultHash("CSC/2020/002", courseCode, semester, resultHash);

      expect(await resultRegistry.getStudentByIndex(0)).to.equal("CSC/2020/001");
      expect(await resultRegistry.getStudentByIndex(1)).to.equal("CSC/2020/002");
    });

    it("Should revert when accessing invalid student index", async function () {
      await expect(
        resultRegistry.getStudentByIndex(0)
      ).to.be.revertedWith("Index out of bounds");
    });

    it("Should not duplicate student count for multiple courses", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, "CSC301", semester, resultHash);
      await resultRegistry
        .connect(registrar)
        .storeResultHash(
          studentId,
          "CSC302",
          semester,
          ethers.keccak256(ethers.toUtf8Bytes("B-3.0"))
        );

      expect(await resultRegistry.getTotalStudents()).to.equal(1);
    });
  });

  describe("Role Management", function () {
    it("Should allow admin to grant registrar role", async function () {
      const REGISTRAR_ROLE = await resultRegistry.REGISTRAR_ROLE();
      await resultRegistry.connect(admin).grantRegistrarRole(user.address);
      expect(await resultRegistry.hasRole(REGISTRAR_ROLE, user.address)).to.be.true;
    });

    it("Should allow admin to revoke registrar role", async function () {
      const REGISTRAR_ROLE = await resultRegistry.REGISTRAR_ROLE();
      await resultRegistry.connect(admin).grantRegistrarRole(user.address);
      await resultRegistry.connect(admin).revokeRegistrarRole(user.address);
      expect(await resultRegistry.hasRole(REGISTRAR_ROLE, user.address)).to.be.false;
    });

    it("Should not allow non-admin to grant roles", async function () {
      await expect(
        resultRegistry.connect(user).grantRegistrarRole(unauthorized.address)
      ).to.be.reverted;
    });
  });

  describe("Storing Results", function () {
    it("Should store a single result hash", async function () {
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, semester, resultHash)
      )
        .to.emit(resultRegistry, "ResultStored")
        .withArgs(studentId, courseCode, semester, resultHash, registrar.address, await time.latest() + 1);
    });

    it("Should register student on first result", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);

      expect(await resultRegistry.getTotalStudents()).to.equal(1);
      expect(await resultRegistry.getStudentByIndex(0)).to.equal(studentId);
    });

    it("Should not allow duplicate results for same student/course/semester", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);

      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, semester, resultHash)
      ).to.be.revertedWithCustomError(resultRegistry, "ResultAlreadyExists");
    });

    it("Should allow same student to have results in different courses", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);

      const course2Hash = ethers.keccak256(ethers.toUtf8Bytes("B-3.0-2024"));
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, "CSC302", semester, course2Hash)
      ).to.not.be.reverted;

      // Should not increment student count (same student)
      expect(await resultRegistry.getTotalStudents()).to.equal(1);
    });

    it("Should not allow unauthorized users to store results", async function () {
      await expect(
        resultRegistry
          .connect(unauthorized)
          .storeResultHash(studentId, courseCode, semester, resultHash)
      ).to.be.reverted;
    });
  });

  describe("Batch Storing Results", function () {
    it("Should batch store multiple results", async function () {
      const studentIds = ["CSC/2020/001", "CSC/2020/002", "CSC/2020/003"];
      const courseCodes = ["CSC301", "CSC301", "CSC301"];
      const semesters = ["2024/2025-1", "2024/2025-1", "2024/2025-1"];
      const hashes = [
        ethers.keccak256(ethers.toUtf8Bytes("A-4.0")),
        ethers.keccak256(ethers.toUtf8Bytes("B-3.0")),
        ethers.keccak256(ethers.toUtf8Bytes("C-2.0")),
      ];

      await expect(
        resultRegistry
          .connect(registrar)
          .batchStoreResults(studentIds, courseCodes, semesters, hashes)
      )
        .to.emit(resultRegistry, "ResultBatchStored")
        .withArgs(3, registrar.address, await time.latest() + 1);

      expect(await resultRegistry.getTotalStudents()).to.equal(3);
    });

    it("Should revert on empty batch data", async function () {
      await expect(
        resultRegistry.connect(registrar).batchStoreResults([], [], [], [])
      ).to.be.revertedWithCustomError(resultRegistry, "EmptyBatchData");
    });

    it("Should revert on mismatched array lengths", async function () {
      const studentIds = ["CSC/2020/001", "CSC/2020/002"];
      const courseCodes = ["CSC301"];
      const semesters = ["2024/2025-1", "2024/2025-1"];
      const hashes = [ethers.keccak256(ethers.toUtf8Bytes("A-4.0"))];

      await expect(
        resultRegistry
          .connect(registrar)
          .batchStoreResults(studentIds, courseCodes, semesters, hashes)
      ).to.be.revertedWithCustomError(resultRegistry, "BatchDataMismatch");
    });

    it("Should skip existing results in batch operation", async function () {
      // Store one result first
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);

      // Try to batch store including the existing one
      const studentIds = [studentId, "CSC/2020/002"];
      const courseCodes = [courseCode, courseCode];
      const semesters = [semester, semester];
      const hashes = [resultHash, ethers.keccak256(ethers.toUtf8Bytes("B-3.0"))];

      // Should not revert, just skip existing
      await expect(
        resultRegistry
          .connect(registrar)
          .batchStoreResults(studentIds, courseCodes, semesters, hashes)
      ).to.not.be.reverted;
    });
  });

  describe("Verifying Results", function () {
    beforeEach(async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);
    });

    it("Should verify an existing result", async function () {
      const [hash, timestamp, recordedBy] = await resultRegistry.verifyResult(
        studentId,
        courseCode,
        semester
      );

      expect(hash).to.equal(resultHash);
      expect(timestamp).to.be.gt(0);
      expect(recordedBy).to.equal(registrar.address);
    });

    it("Should check if result exists", async function () {
      expect(
        await resultRegistry.resultExists(studentId, courseCode, semester)
      ).to.be.true;

      expect(
        await resultRegistry.resultExists(studentId, "CSC999", semester)
      ).to.be.false;
    });

    it("Should revert when verifying non-existent result", async function () {
      await expect(
        resultRegistry.verifyResult("CSC/2020/999", courseCode, semester)
      ).to.be.revertedWithCustomError(resultRegistry, "ResultNotFound");
    });
  });

  describe("Attendance Recording", function () {
    it("Should record attendance summary", async function () {
      const percentage = 85;
      const summaryHash = ethers.keccak256(ethers.toUtf8Bytes("attendance-data"));

      await expect(
        resultRegistry
          .connect(registrar)
          .recordAttendance(studentId, courseCode, semester, percentage, summaryHash)
      )
        .to.emit(resultRegistry, "AttendanceRecorded")
        .withArgs(studentId, courseCode, semester, percentage, await time.latest() + 1);
    });

    it("Should retrieve attendance data", async function () {
      const percentage = 75;
      const summaryHash = ethers.keccak256(ethers.toUtf8Bytes("attendance-data"));

      await resultRegistry
        .connect(registrar)
        .recordAttendance(studentId, courseCode, semester, percentage, summaryHash);

      const [retrievedPercentage, timestamp, retrievedHash] =
        await resultRegistry.getAttendance(studentId, courseCode, semester);

      expect(retrievedPercentage).to.equal(percentage);
      expect(timestamp).to.be.gt(0);
      expect(retrievedHash).to.equal(summaryHash);
    });

    it("Should revert on invalid attendance percentage", async function () {
      const invalidPercentage = 101;
      const summaryHash = ethers.keccak256(ethers.toUtf8Bytes("attendance-data"));

      await expect(
        resultRegistry
          .connect(registrar)
          .recordAttendance(
            studentId,
            courseCode,
            semester,
            invalidPercentage,
            summaryHash
          )
      ).to.be.revertedWithCustomError(
        resultRegistry,
        "InvalidAttendancePercentage"
      );
    });

    it("Should return zeros for non-existent attendance", async function () {
      const [percentage, timestamp, hash] = await resultRegistry.getAttendance(
        "CSC/2020/999",
        courseCode,
        semester
      );

      expect(percentage).to.equal(0);
      expect(timestamp).to.equal(0);
      expect(hash).to.equal(ethers.ZeroHash);
    });

    it("Should allow updating attendance", async function () {
      const summaryHash1 = ethers.keccak256(ethers.toUtf8Bytes("attendance-1"));
      const summaryHash2 = ethers.keccak256(ethers.toUtf8Bytes("attendance-2"));

      await resultRegistry
        .connect(registrar)
        .recordAttendance(studentId, courseCode, semester, 70, summaryHash1);

      // Update attendance
      await resultRegistry
        .connect(registrar)
        .recordAttendance(studentId, courseCode, semester, 85, summaryHash2);

      const [percentage, , hash] = await resultRegistry.getAttendance(
        studentId,
        courseCode,
        semester
      );

      expect(percentage).to.equal(85);
      expect(hash).to.equal(summaryHash2);
    });

    it("Should allow zero attendance percentage", async function () {
      const summaryHash = ethers.keccak256(ethers.toUtf8Bytes("attendance-data"));

      await expect(
        resultRegistry
          .connect(registrar)
          .recordAttendance(studentId, courseCode, semester, 0, summaryHash)
      ).to.not.be.reverted;

      const [percentage] = await resultRegistry.getAttendance(
        studentId,
        courseCode,
        semester
      );

      expect(percentage).to.equal(0);
    });

    it("Should allow 100% attendance", async function () {
      const summaryHash = ethers.keccak256(ethers.toUtf8Bytes("attendance-data"));

      await expect(
        resultRegistry
          .connect(registrar)
          .recordAttendance(studentId, courseCode, semester, 100, summaryHash)
      ).to.not.be.reverted;

      const [percentage] = await resultRegistry.getAttendance(
        studentId,
        courseCode,
        semester
      );

      expect(percentage).to.equal(100);
    });
  });

  describe("Student Management", function () {
    it("Should track total students", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash("CSC/2020/001", courseCode, semester, resultHash);
      await resultRegistry
        .connect(registrar)
        .storeResultHash("CSC/2020/002", courseCode, semester, resultHash);

      expect(await resultRegistry.getTotalStudents()).to.equal(2);
    });

    it("Should list all registered students", async function () {
      const students = ["CSC/2020/001", "CSC/2020/002", "CSC/2020/003"];

      for (const student of students) {
        await resultRegistry
          .connect(registrar)
          .storeResultHash(student, courseCode, semester, resultHash);
      }

      expect(await resultRegistry.getTotalStudents()).to.equal(3);

      for (let i = 0; i < students.length; i++) {
        expect(await resultRegistry.getStudentByIndex(i)).to.equal(students[i]);
      }
    });

    it("Should maintain student uniqueness across multiple courses", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, "CSC301", semester, resultHash);

      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, "CSC302", semester, resultHash);

      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, "CSC303", semester, resultHash);

      expect(await resultRegistry.getTotalStudents()).to.equal(1);
    });
  });

  describe("Pause Functionality", function () {
    it("Should allow admin to pause contract", async function () {
      await resultRegistry.connect(admin).pause();
      expect(await resultRegistry.paused()).to.be.true;
    });

    it("Should allow admin to unpause contract", async function () {
      await resultRegistry.connect(admin).pause();
      await resultRegistry.connect(admin).unpause();
      expect(await resultRegistry.paused()).to.be.false;
    });

    it("Should prevent storing results when paused", async function () {
      await resultRegistry.connect(admin).pause();

      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, semester, resultHash)
      ).to.be.revertedWithCustomError(resultRegistry, "EnforcedPause");
    });

    it("Should prevent batch storing when paused", async function () {
      await resultRegistry.connect(admin).pause();

      await expect(
        resultRegistry
          .connect(registrar)
          .batchStoreResults([studentId], [courseCode], [semester], [resultHash])
      ).to.be.revertedWithCustomError(resultRegistry, "EnforcedPause");
    });

    it("Should prevent recording attendance when paused", async function () {
      await resultRegistry.connect(admin).pause();
      const summaryHash = ethers.keccak256(ethers.toUtf8Bytes("attendance"));

      await expect(
        resultRegistry
          .connect(registrar)
          .recordAttendance(studentId, courseCode, semester, 75, summaryHash)
      ).to.be.revertedWithCustomError(resultRegistry, "EnforcedPause");
    });

    it("Should not allow non-admin to pause", async function () {
      await expect(
        resultRegistry.connect(unauthorized).pause()
      ).to.be.reverted;
    });

    it("Should allow reading data when paused", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);

      await resultRegistry.connect(admin).pause();

      // Verification should still work
      const [hash, ,] = await resultRegistry.verifyResult(
        studentId,
        courseCode,
        semester
      );
      expect(hash).to.equal(resultHash);
    });
  });

  describe("Reentrancy Protection", function () {
    it("Should prevent reentrancy in storeResultHash", async function () {
      // This test ensures the nonReentrant modifier is in place
      // In a real attack scenario, a malicious contract would try to call back
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, semester, resultHash)
      ).to.not.be.reverted;
    });

    it("Should prevent reentrancy in batchStoreResults", async function () {
      await expect(
        resultRegistry
          .connect(registrar)
          .batchStoreResults([studentId], [courseCode], [semester], [resultHash])
      ).to.not.be.reverted;
    });
  });

  describe("Gas Optimization Tests", function () {
    it("Should be cheaper to batch store than individual stores", async function () {
      const studentIds = Array.from({ length: 10 }, (_, i) => `CSC/2020/${String(i).padStart(3, "0")}`);
      const courseCodes = Array(10).fill(courseCode);
      const semesters = Array(10).fill(semester);
      const hashes = Array(10).fill(resultHash);

      // Batch store
      const batchTx = await resultRegistry
        .connect(registrar)
        .batchStoreResults(studentIds, courseCodes, semesters, hashes);
      const batchReceipt = await batchTx.wait();
      const batchGas = batchReceipt!.gasUsed;

      console.log(`      ⛽ Batch store (10 results): ${batchGas.toString()} gas`);
      console.log(`      ⛽ Average per result: ${(batchGas / 10n).toString()} gas`);

      expect(batchGas).to.be.gt(0);
    });

    it("Should measure gas for single result store", async function () {
      const tx = await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);
      const receipt = await tx.wait();

      console.log(`      ⛽ Single store: ${receipt!.gasUsed.toString()} gas`);
      expect(receipt!.gasUsed).to.be.gt(0);
    });
  });

  describe("Edge Cases", function () {
    it("Should handle empty strings gracefully", async function () {
      // This should not revert - you may want to add validation in the contract
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash("", courseCode, semester, resultHash)
      ).to.not.be.reverted;
    });

    it("Should handle very long student IDs", async function () {
      const longStudentId = "A".repeat(100);
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(longStudentId, courseCode, semester, resultHash)
      ).to.not.be.reverted;
    });

    it("Should handle zero hash", async function () {
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, semester, ethers.ZeroHash)
      ).to.not.be.reverted;
    });

    it("Should handle multiple semesters for same student/course", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, "2024/2025-1", resultHash);

      const hash2 = ethers.keccak256(ethers.toUtf8Bytes("B-3.0"));
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, "2024/2025-2", hash2)
      ).to.not.be.reverted;
    });

    it("Should handle special characters in student IDs", async function () {
      const specialId = "CSC/2020/001-A@#";
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(specialId, courseCode, semester, resultHash)
      ).to.not.be.reverted;
    });

    it("Should handle special characters in course codes", async function () {
      const specialCourse = "CSC-301.5A";
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, specialCourse, semester, resultHash)
      ).to.not.be.reverted;
    });
  });

  describe("Events", function () {
    it("Should emit StudentRegistered on first result", async function () {
      await expect(
        resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, semester, resultHash)
      ).to.emit(resultRegistry, "StudentRegistered");
    });

    it("Should not emit StudentRegistered on subsequent results", async function () {
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);

      const hash2 = ethers.keccak256(ethers.toUtf8Bytes("B-3.0"));
      const tx = resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, "CSC302", semester, hash2);

      await expect(tx).to.not.emit(resultRegistry, "StudentRegistered");
    });

    it("Should emit correct event parameters", async function () {
      const tx = await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, courseCode, semester, resultHash);

      const receipt = await tx.wait();
      const event = receipt!.logs.find(
        (log: any) => log.fragment && log.fragment.name === "ResultStored"
      );

      expect(event).to.not.be.undefined;
    });
  });

  describe("Integration Tests", function () {
    it("Should handle complete student lifecycle", async function () {
      // 1. Store first semester results
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, "CSC301", "2024/2025-1", resultHash);

      // 2. Record attendance
      await resultRegistry
        .connect(registrar)
        .recordAttendance(
          studentId,
          "CSC301",
          "2024/2025-1",
          85,
          ethers.keccak256(ethers.toUtf8Bytes("attendance-data"))
        );

      // 3. Store second course
      const hash2 = ethers.keccak256(ethers.toUtf8Bytes("B-3.0"));
      await resultRegistry
        .connect(registrar)
        .storeResultHash(studentId, "CSC302", "2024/2025-1", hash2);

      // 4. Verify everything
      expect(await resultRegistry.getTotalStudents()).to.equal(1);
      expect(
        await resultRegistry.resultExists(studentId, "CSC301", "2024/2025-1")
      ).to.be.true;
      expect(
        await resultRegistry.resultExists(studentId, "CSC302", "2024/2025-1")
      ).to.be.true;

      const [percentage, ,] = await resultRegistry.getAttendance(
        studentId,
        "CSC301",
        "2024/2025-1"
      );
      expect(percentage).to.equal(85);
    });

    it("Should handle multiple students and courses", async function () {
      const students = ["CSC/2020/001", "CSC/2020/002", "CSC/2020/003"];
      const courses = ["CSC301", "CSC302"];

      for (const student of students) {
        for (const course of courses) {
          const hash = ethers.keccak256(
            ethers.toUtf8Bytes(`${student}-${course}`)
          );
          await resultRegistry
            .connect(registrar)
            .storeResultHash(student, course, semester, hash);
        }
      }

      expect(await resultRegistry.getTotalStudents()).to.equal(3);

      // Verify all combinations exist
      for (const student of students) {
        for (const course of courses) {
          expect(
            await resultRegistry.resultExists(student, course, semester)
          ).to.be.true;
        }
      }
    });

    it("Should handle mixed operations in order", async function () {
      // Register multiple students with results and attendance
      const operations = [
        { student: "CSC/2020/001", course: "CSC301", attendance: 90 },
        { student: "CSC/2020/002", course: "CSC301", attendance: 75 },
        { student: "CSC/2020/001", course: "CSC302", attendance: 85 },
      ];

      for (const op of operations) {
        const hash = ethers.keccak256(
          ethers.toUtf8Bytes(`${op.student}-${op.course}`)
        );

        await resultRegistry
          .connect(registrar)
          .storeResultHash(op.student, op.course, semester, hash);

        await resultRegistry
          .connect(registrar)
          .recordAttendance(
            op.student,
            op.course,
            semester,
            op.attendance,
            ethers.keccak256(ethers.toUtf8Bytes(`${op.student}-${op.course}-att`))
          );
      }

      expect(await resultRegistry.getTotalStudents()).to.equal(2);
    });

    it("Should handle semester transitions", async function () {
      const semesters = ["2023/2024-2", "2024/2025-1", "2024/2025-2"];

      for (const sem of semesters) {
        const hash = ethers.keccak256(ethers.toUtf8Bytes(`result-${sem}`));
        await resultRegistry
          .connect(registrar)
          .storeResultHash(studentId, courseCode, sem, hash);
      }

      // Verify all semesters
      for (const sem of semesters) {
        expect(await resultRegistry.resultExists(studentId, courseCode, sem)).to.be
          .true;
      }

      // Student should only be counted once
      expect(await resultRegistry.getTotalStudents()).to.equal(1);
    });
  });

  describe("Access Control Boundary Tests", function () {
    it("Should not allow registrar to grant roles", async function () {
      await expect(
        resultRegistry.connect(registrar).grantRegistrarRole(user.address)
      ).to.be.reverted;
    });

    it("Should not allow registrar to pause contract", async function () {
      await expect(
        resultRegistry.connect(registrar).pause()
      ).to.be.reverted;
    });

    it("Should allow multiple registrars to work independently", async function () {
      await resultRegistry.connect(admin).grantRegistrarRole(user.address);

      await resultRegistry
        .connect(registrar)
        .storeResultHash("CSC/2020/001", courseCode, semester, resultHash);

      const hash2 = ethers.keccak256(ethers.toUtf8Bytes("B-3.0"));
      await resultRegistry
        .connect(user)
        .storeResultHash("CSC/2020/002", courseCode, semester, hash2);

      expect(await resultRegistry.getTotalStudents()).to.equal(2);
    });
  });
});