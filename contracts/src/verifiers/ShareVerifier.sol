// SPDX-License-Identifier: GPL-3.0
/*
    Copyright 2021 0KIMS association.

    This file is generated with [snarkJS](https://github.com/iden3/snarkjs).

    snarkJS is a free software: you can redistribute it and/or modify it
    under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    snarkJS is distributed in the hope that it will be useful, but WITHOUT
    ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
    or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public
    License for more details.

    You should have received a copy of the GNU General Public License
    along with snarkJS. If not, see <https://www.gnu.org/licenses/>.
*/

pragma solidity >=0.7.0 <0.9.0;

contract ShareVerifier {
    // Scalar field size
    uint256 constant r    = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    // Base field size
    uint256 constant q   = 21888242871839275222246405745257275088696311157297823662689037894645226208583;

    // Verification Key data
    uint256 constant alphax  = 16428432848801857252194528405604668803277877773566238944394625302971855135431;
    uint256 constant alphay  = 16846502678714586896801519656441059708016666274385668027902869494772365009666;
    uint256 constant betax1  = 3182164110458002340215786955198810119980427837186618912744689678939861918171;
    uint256 constant betax2  = 16348171800823588416173124589066524623406261996681292662100840445103873053252;
    uint256 constant betay1  = 4920802715848186258981584729175884379674325733638798907835771393452862684714;
    uint256 constant betay2  = 19687132236965066906216944365591810874384658708175106803089633851114028275753;
    uint256 constant gammax1 = 11559732032986387107991004021392285783925812861821192530917403151452391805634;
    uint256 constant gammax2 = 10857046999023057135944570762232829481370756359578518086990519993285655852781;
    uint256 constant gammay1 = 4082367875863433681332203403145435568316851327593401208105741076214120093531;
    uint256 constant gammay2 = 8495653923123431417604973247489272438418190587263600148770280649306958101930;
    uint256 constant deltax1 = 1320912277409184425603545164298659891522912886803119988378063709179465189696;
    uint256 constant deltax2 = 16548300754678527163477213774117867337649759736835453044972432160987151972790;
    uint256 constant deltay1 = 20725631323255105836492076513165235831924063533918478756724216145779105505457;
    uint256 constant deltay2 = 740211048349703932445508335116495627417456346430427719917490118206796144965;

    
    uint256 constant IC0x = 17523218589411453954561297996227041911657918718485677103189210785401997788348;
    uint256 constant IC0y = 10645942583026337583195754173077237037722957548394451194581598606498763141431;
    
    uint256 constant IC1x = 18336447383384265409112552844373851902723356233739269012014302873256073122374;
    uint256 constant IC1y = 9989622570660487486257313953576452790217834412257276781259100765338038211079;
    
    uint256 constant IC2x = 6131722937651726568956884905379645162347940849202472521921981456237586637394;
    uint256 constant IC2y = 9040719222470377852136347432177993109943680972470916238495037897509710039762;
    
    uint256 constant IC3x = 16450757977745251612491148792563395449207530505575417210672782762571065557336;
    uint256 constant IC3y = 10497561536895767518851874781673857259266408052603573165174961360161480725984;
    
    uint256 constant IC4x = 11918399166979178916991271600717134039212634511692551958559258649660877208917;
    uint256 constant IC4y = 14850191063175248458918371186576933669427660436670493789829318579258189388280;
    
    uint256 constant IC5x = 7875013018574199954571973292862311095655634139020349527632595851890416451213;
    uint256 constant IC5y = 12560893459846187483653471186659167116731785397164126933733747905562825590651;
    
    uint256 constant IC6x = 11590934396986532535996995128188136391841692983746367989201738032181859639011;
    uint256 constant IC6y = 3273423415868952897313853741978697831968056216095581248405504152050158460010;
    
    uint256 constant IC7x = 10058231421547845658043254361874235092689771579618631186981191178876390309280;
    uint256 constant IC7y = 14126595641466373499090923319642242059655933589996150968105641150269746640997;
    
    uint256 constant IC8x = 1174480808960819917205014546764681729886946209427560559768471526166910251773;
    uint256 constant IC8y = 9405919405931734309599164806115019847479123797965427002809519806397913965213;
    
    uint256 constant IC9x = 20581800023959974052489810113741772158130574535049599217810027692941543638428;
    uint256 constant IC9y = 10356401588946347214709011003123090164142699900817037481483859568645602131674;
    
    uint256 constant IC10x = 21086588623041309033333563825492579549424680925727547178871884883286334312582;
    uint256 constant IC10y = 16344407565002526444160065411880566037033124097335697741478939565400951314227;
    
    uint256 constant IC11x = 3144679915281459867957363237014431759293468208647064431155930148571471104636;
    uint256 constant IC11y = 586002434241897031417080657216271410448693053802637958839671356108556889286;
    
    uint256 constant IC12x = 16229409898561339574535067820857359062220328214183234562365979237853559637719;
    uint256 constant IC12y = 17120880916178441845841865374935322180285186930730434994600699954313363930621;
    
    uint256 constant IC13x = 8020292693521967523104116109647747463106302042170629102264657435234477978285;
    uint256 constant IC13y = 10224657045018260156888268698318727938134938268885168411420033190235679633700;
    
    uint256 constant IC14x = 5006578991920422303781850545375766556065651192956010866290475433372669856020;
    uint256 constant IC14y = 2813127658560735569792988763881294382205560118283312350066320566772374597829;
    
    uint256 constant IC15x = 2602845728599494990709703619400350547217238675294399239027805537021125900728;
    uint256 constant IC15y = 4287578849827001808487031243390190038382832670517876155422441071509791028020;
    
    uint256 constant IC16x = 20721096590539001581997685533688897267025067638235599176318098926796720481565;
    uint256 constant IC16y = 20111037799750970989607097965131260690219033971262618823468414649154462151051;
    
    uint256 constant IC17x = 5012383598277552090892452835775732818432017519367533899410040217786929987470;
    uint256 constant IC17y = 4974245970419536240737331262206514054031257654064627859402250470405075642758;
    
    uint256 constant IC18x = 11430494688885528231203756256314541715041899854491157776282238594202154475903;
    uint256 constant IC18y = 11829672139311276900715294205933128757362159666493809040272317113267286022919;
    
    uint256 constant IC19x = 6217281814920223935936908879450472144744296613203409710035412238727453180320;
    uint256 constant IC19y = 4187459500658334930623169266029034328680069082511164370837426455863622419106;
    
    uint256 constant IC20x = 9714361109738623319169192881851347660200677849522227245260730185437503676875;
    uint256 constant IC20y = 69239812487807710553934881833276896922455283723937197956424134392546177147;
    
    uint256 constant IC21x = 12163633011376580228742988610584491766170657961388750109722253965732447035572;
    uint256 constant IC21y = 14627740087458915078713311717897951647397681355324034560876296865085113385610;
    
 
    // Memory data
    uint16 constant pVk = 0;
    uint16 constant pPairing = 128;

    uint16 constant pLastMem = 896;

    function verifyProof(uint[2] calldata _pA, uint[2][2] calldata _pB, uint[2] calldata _pC, uint[21] calldata _pubSignals) public view returns (bool) {
        assembly {
            function checkField(v) {
                if iszero(lt(v, r)) {
                    mstore(0, 0)
                    return(0, 0x20)
                }
            }
            
            // G1 function to multiply a G1 value(x,y) to value in an address
            function g1_mulAccC(pR, x, y, s) {
                let success
                let mIn := mload(0x40)
                mstore(mIn, x)
                mstore(add(mIn, 32), y)
                mstore(add(mIn, 64), s)

                success := staticcall(sub(gas(), 2000), 7, mIn, 96, mIn, 64)

                if iszero(success) {
                    mstore(0, 0)
                    return(0, 0x20)
                }

                mstore(add(mIn, 64), mload(pR))
                mstore(add(mIn, 96), mload(add(pR, 32)))

                success := staticcall(sub(gas(), 2000), 6, mIn, 128, pR, 64)

                if iszero(success) {
                    mstore(0, 0)
                    return(0, 0x20)
                }
            }

            function checkPairing(pA, pB, pC, pubSignals, pMem) -> isOk {
                let _pPairing := add(pMem, pPairing)
                let _pVk := add(pMem, pVk)

                mstore(_pVk, IC0x)
                mstore(add(_pVk, 32), IC0y)

                // Compute the linear combination vk_x
                
                g1_mulAccC(_pVk, IC1x, IC1y, calldataload(add(pubSignals, 0)))
                
                g1_mulAccC(_pVk, IC2x, IC2y, calldataload(add(pubSignals, 32)))
                
                g1_mulAccC(_pVk, IC3x, IC3y, calldataload(add(pubSignals, 64)))
                
                g1_mulAccC(_pVk, IC4x, IC4y, calldataload(add(pubSignals, 96)))
                
                g1_mulAccC(_pVk, IC5x, IC5y, calldataload(add(pubSignals, 128)))
                
                g1_mulAccC(_pVk, IC6x, IC6y, calldataload(add(pubSignals, 160)))
                
                g1_mulAccC(_pVk, IC7x, IC7y, calldataload(add(pubSignals, 192)))
                
                g1_mulAccC(_pVk, IC8x, IC8y, calldataload(add(pubSignals, 224)))
                
                g1_mulAccC(_pVk, IC9x, IC9y, calldataload(add(pubSignals, 256)))
                
                g1_mulAccC(_pVk, IC10x, IC10y, calldataload(add(pubSignals, 288)))
                
                g1_mulAccC(_pVk, IC11x, IC11y, calldataload(add(pubSignals, 320)))
                
                g1_mulAccC(_pVk, IC12x, IC12y, calldataload(add(pubSignals, 352)))
                
                g1_mulAccC(_pVk, IC13x, IC13y, calldataload(add(pubSignals, 384)))
                
                g1_mulAccC(_pVk, IC14x, IC14y, calldataload(add(pubSignals, 416)))
                
                g1_mulAccC(_pVk, IC15x, IC15y, calldataload(add(pubSignals, 448)))
                
                g1_mulAccC(_pVk, IC16x, IC16y, calldataload(add(pubSignals, 480)))
                
                g1_mulAccC(_pVk, IC17x, IC17y, calldataload(add(pubSignals, 512)))
                
                g1_mulAccC(_pVk, IC18x, IC18y, calldataload(add(pubSignals, 544)))
                
                g1_mulAccC(_pVk, IC19x, IC19y, calldataload(add(pubSignals, 576)))
                
                g1_mulAccC(_pVk, IC20x, IC20y, calldataload(add(pubSignals, 608)))
                
                g1_mulAccC(_pVk, IC21x, IC21y, calldataload(add(pubSignals, 640)))
                

                // -A
                mstore(_pPairing, calldataload(pA))
                mstore(add(_pPairing, 32), mod(sub(q, calldataload(add(pA, 32))), q))

                // B
                mstore(add(_pPairing, 64), calldataload(pB))
                mstore(add(_pPairing, 96), calldataload(add(pB, 32)))
                mstore(add(_pPairing, 128), calldataload(add(pB, 64)))
                mstore(add(_pPairing, 160), calldataload(add(pB, 96)))

                // alpha1
                mstore(add(_pPairing, 192), alphax)
                mstore(add(_pPairing, 224), alphay)

                // beta2
                mstore(add(_pPairing, 256), betax1)
                mstore(add(_pPairing, 288), betax2)
                mstore(add(_pPairing, 320), betay1)
                mstore(add(_pPairing, 352), betay2)

                // vk_x
                mstore(add(_pPairing, 384), mload(add(pMem, pVk)))
                mstore(add(_pPairing, 416), mload(add(pMem, add(pVk, 32))))


                // gamma2
                mstore(add(_pPairing, 448), gammax1)
                mstore(add(_pPairing, 480), gammax2)
                mstore(add(_pPairing, 512), gammay1)
                mstore(add(_pPairing, 544), gammay2)

                // C
                mstore(add(_pPairing, 576), calldataload(pC))
                mstore(add(_pPairing, 608), calldataload(add(pC, 32)))

                // delta2
                mstore(add(_pPairing, 640), deltax1)
                mstore(add(_pPairing, 672), deltax2)
                mstore(add(_pPairing, 704), deltay1)
                mstore(add(_pPairing, 736), deltay2)


                let success := staticcall(sub(gas(), 2000), 8, _pPairing, 768, _pPairing, 0x20)

                isOk := and(success, mload(_pPairing))
            }

            let pMem := mload(0x40)
            mstore(0x40, add(pMem, pLastMem))

            // Validate that all evaluations ∈ F
            
            checkField(calldataload(add(_pubSignals, 0)))
            
            checkField(calldataload(add(_pubSignals, 32)))
            
            checkField(calldataload(add(_pubSignals, 64)))
            
            checkField(calldataload(add(_pubSignals, 96)))
            
            checkField(calldataload(add(_pubSignals, 128)))
            
            checkField(calldataload(add(_pubSignals, 160)))
            
            checkField(calldataload(add(_pubSignals, 192)))
            
            checkField(calldataload(add(_pubSignals, 224)))
            
            checkField(calldataload(add(_pubSignals, 256)))
            
            checkField(calldataload(add(_pubSignals, 288)))
            
            checkField(calldataload(add(_pubSignals, 320)))
            
            checkField(calldataload(add(_pubSignals, 352)))
            
            checkField(calldataload(add(_pubSignals, 384)))
            
            checkField(calldataload(add(_pubSignals, 416)))
            
            checkField(calldataload(add(_pubSignals, 448)))
            
            checkField(calldataload(add(_pubSignals, 480)))
            
            checkField(calldataload(add(_pubSignals, 512)))
            
            checkField(calldataload(add(_pubSignals, 544)))
            
            checkField(calldataload(add(_pubSignals, 576)))
            
            checkField(calldataload(add(_pubSignals, 608)))
            
            checkField(calldataload(add(_pubSignals, 640)))
            

            // Validate all evaluations
            let isValid := checkPairing(_pA, _pB, _pC, _pubSignals, pMem)

            mstore(0, isValid)
             return(0, 0x20)
         }
     }
 }
