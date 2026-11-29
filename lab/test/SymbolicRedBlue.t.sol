// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "forge-std/Test.sol";
import "../contracts/VulnerableBank.sol";
import "../contracts/FixedBank.sol";
import "../contracts/StaleOracleVault.sol";
import "../contracts/FreshOracleVault.sol";
import "./OracleHonestyTest.t.sol";

interface IBank {
    function deposit() external payable;
    function withdraw() external;
    function balances(address user) external view returns (uint256);
}

contract GenericReentrantCaller {
    IBank public immutable bank;
    uint256 public immutable maxReentries;
    uint256 public reentries;

    constructor(address _bank, uint256 _maxReentries) {
        bank = IBank(_bank);
        maxReentries = _maxReentries;
    }

    function runAttack() external payable {
        bank.deposit{value: msg.value}();
        bank.withdraw();
    }

    receive() external payable {
        if (reentries < maxReentries && address(bank).balance > 0) {
            reentries += 1;
            try bank.withdraw() {} catch {
                // Reentry reverted as expected on a CEI-protected bank.
                reentries = reentries;
            }
        }
    }
}

/// @notice Halmos Red/Blue symbolic verification suite.
/// - `check_blue_*` properties MUST hold across all symbolic inputs (Blue Prover).
/// - `check_red_*` properties assert safety on vulnerable contracts so Halmos
///   synthesizes concrete counterexample exploit witnesses (Red Falsifier).
contract SymbolicRedBlueTest is Test {
    uint256 constant MAX_AGE = 3600;
    address constant VICTIM = address(0x1001);

    VulnerableBank vulnBank;
    FixedBank fixedBank;
    GenericReentrantCaller vulnAttacker;
    GenericReentrantCaller fixedAttacker;
    MockFeed feed;
    StaleOracleVault staleVault;
    FreshOracleVault freshVault;

    function setUp() public {
        vm.warp(1_700_000_000);
        vulnBank = new VulnerableBank();
        fixedBank = new FixedBank();
        vulnAttacker = new GenericReentrantCaller(address(vulnBank), 1);
        fixedAttacker = new GenericReentrantCaller(address(fixedBank), 2);
        feed = new MockFeed();
        feed.setRound(10, 2000e8, block.timestamp, 10);
        staleVault = new StaleOracleVault(address(feed), MAX_AGE);
        freshVault = new FreshOracleVault(address(feed), MAX_AGE);
    }

    /// @notice RED PROBE: expected to be FALSIFIED by Halmos with concrete drain inputs.
    function check_red_vulnerableBank_solvency(
        uint96 victimDeposit,
        uint96 attackerDeposit
    ) public {
        vm.assume(victimDeposit > 0 && attackerDeposit > 0);
        vm.assume(uint256(victimDeposit) >= uint256(attackerDeposit));

        vm.deal(VICTIM, uint256(victimDeposit));
        vm.prank(VICTIM);
        vulnBank.deposit{value: uint256(victimDeposit)}();

        vm.deal(address(this), uint256(attackerDeposit));
        vm.deal(address(vulnAttacker), 0);
        vulnAttacker.runAttack{value: uint256(attackerDeposit)}();

        uint256 recordedLiabilities =
            vulnBank.balances(VICTIM) + vulnBank.balances(address(vulnAttacker));
        assert(address(vulnBank).balance >= recordedLiabilities);
    }

    /// @notice BLUE PROOF: Halmos symbolically proves CEI FixedBank preserves solvency
    /// against arbitrary reentrant withdrawal attempts.
    function check_blue_fixedBank_solvency(
        uint96 victimDeposit,
        uint96 attackerDeposit
    ) public {
        vm.assume(victimDeposit > 0 && attackerDeposit > 0);

        vm.deal(VICTIM, uint256(victimDeposit));
        vm.prank(VICTIM);
        fixedBank.deposit{value: uint256(victimDeposit)}();

        vm.deal(address(this), uint256(attackerDeposit));
        vm.deal(address(fixedAttacker), 0);
        fixedAttacker.runAttack{value: uint256(attackerDeposit)}();

        uint256 recordedLiabilities =
            fixedBank.balances(VICTIM) + fixedBank.balances(address(fixedAttacker));
        assert(address(fixedBank).balance >= recordedLiabilities);
        assert(address(fixedAttacker).balance == uint256(attackerDeposit));
    }

    /// @notice RED PROBE: expected to be FALSIFIED by Halmos with a concrete stale age > MAX_AGE.
    function check_red_staleOracle_rejects_stale(uint64 age, uint64 collateral) public {
        vm.assume(age > MAX_AGE && age < 1_000_000_000);
        vm.assume(collateral > 0 && collateral < 1e12);

        feed.setRound(10, 2000e8, block.timestamp - uint256(age), 10);

        bool reverted = false;
        try staleVault.borrow(uint256(collateral)) {
            reverted = false;
        } catch {
            reverted = true;
        }
        assert(reverted);
    }

    /// @notice BLUE PROOF: Halmos symbolically proves FreshOracleVault always reverts on stale feeds.
    function check_blue_freshOracle_rejects_stale(uint64 age, uint64 collateral) public {
        vm.assume(age > MAX_AGE && age < 1_000_000_000);
        vm.assume(collateral > 0 && collateral < 1e12);

        feed.setRound(10, 2000e8, block.timestamp - uint256(age), 10);

        bool reverted = false;
        try freshVault.borrow(uint256(collateral)) {
            reverted = false;
        } catch {
            reverted = true;
        }
        assert(reverted);
    }
}
