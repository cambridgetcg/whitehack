// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "forge-std/Test.sol";
import "../contracts/StaleOracleVault.sol";
import "../contracts/FreshOracleVault.sol";

contract MockFeed is IPriceFeed {
    uint80 public roundId;
    int256 public answer;
    uint256 public updatedAt;
    uint80 public answeredInRound;

    function setRound(
        uint80 _roundId,
        int256 _answer,
        uint256 _updatedAt,
        uint80 _answeredInRound
    ) external {
        roundId = _roundId;
        answer = _answer;
        updatedAt = _updatedAt;
        answeredInRound = _answeredInRound;
    }

    function latestAnswer() external view returns (int256) {
        return answer;
    }

    function latestRoundData()
        external
        view
        returns (uint80, int256, uint256, uint256, uint80)
    {
        return (roundId, answer, updatedAt, updatedAt, answeredInRound);
    }
}

contract OracleHonestyTest is Test {
    MockFeed feed;
    StaleOracleVault staleVault;
    FreshOracleVault freshVault;

    uint256 constant MAX_AGE = 3600;

    function setUp() public {
        vm.warp(1_700_000_000);
        feed = new MockFeed();
        feed.setRound(10, 2000e8, block.timestamp, 10);
        staleVault = new StaleOracleVault(address(feed), MAX_AGE);
        freshVault = new FreshOracleVault(address(feed), MAX_AGE);
    }

    /// @notice Red PoC: stale price from 2 days ago is silently accepted by StaleOracleVault.
    function testRedStaleOracleExploitSucceeds() public {
        uint256 staleTs = block.timestamp - 2 days;
        feed.setRound(10, 2000e8, staleTs, 10);

        uint256 minted = staleVault.borrow(10);
        assertEq(minted, 20_000, "StaleOracleVault accepted a 2-day-old price as live");
    }

    /// @notice Blue invariant: FreshOracleVault rejects any feed older than MAX_AGE.
    function testFuzzBlueFreshOracleRejectsStale(uint64 age, uint64 collateral) public {
        vm.assume(age > MAX_AGE && age <= 365 days);
        vm.assume(collateral > 0 && collateral <= 1e12);

        uint256 staleTs = block.timestamp - uint256(age);
        feed.setRound(10, 2000e8, staleTs, 10);

        vm.expectRevert(
            abi.encodeWithSelector(
                FreshOracleVault.StalePrice.selector,
                staleTs,
                block.timestamp,
                MAX_AGE
            )
        );
        freshVault.borrow(uint256(collateral));
    }

    function testBlueFreshOracleAllowsLivePrice() public {
        feed.setRound(10, 2000e8, block.timestamp - 60, 10);
        uint256 minted = freshVault.borrow(5);
        assertEq(minted, 10_000, "FreshOracleVault should serve fresh round");
    }
}
