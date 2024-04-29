#include <Arduino.h>

//#define DEBUG 1

#define PIN_ROW_CLOCK 23
#define PIN_ROW_STROBE 22
#define PIN_ROW_DATA_ATOP 21
#define PIN_ROW_DATA_ABTM 20
#define PIN_ROW_DATA_BTOP 19
#define PIN_ROW_DATA_BBTM 18
#define PIN_COL_ADDR0 17
#define PIN_COL_ADDR1 16
#define PIN_COL_ADDR2 15
#define PIN_COL_STROBE 14

#define SerialD Serial2   // Frame data UART
#define SerialC Serial7   // Control message UART

#define BAUD_SERIALD 1000000
#define BAUD_SERIALC 115200

#define ROW_BYTES 15
#define ROW_LEDS ROW_BYTES * 8
#define ROWS 7

#define FRAME_BYTES ROW_BYTES *ROWS * 4

#define TIME_ROW_US 200
#define TIME_SERIAL_MS 10

struct frameData
{
  uint8_t aTop[ROWS][ROW_BYTES];
  uint8_t aBtm[ROWS][ROW_BYTES];
  uint8_t bTop[ROWS][ROW_BYTES];
  uint8_t bBtm[ROWS][ROW_BYTES];
};

void setPinModes();
void rowShiftOut(uint8_t *, uint8_t *, uint8_t *, uint8_t *);
void setColAddr(int);
void displayLEDs(bool);

uint8_t brightness = 128;

frameData *currentFrame = NULL;
frameData *nextFrame = NULL;
uint8_t incomingFrame[FRAME_BYTES];
int currentRow = 0;
elapsedMicros sinceRow;

void newIncomingFrame(bool);
int incomingByteCount = 0;
uint8_t readBuffer[FRAME_BYTES * 2];
elapsedMillis sinceSerial;

#ifdef DEBUG
void printTime();
frameData *loadTestData(uint8_t);
elapsedMillis sinceTestData;
elapsedMicros sincePT;
elapsedMicros sinceFrame;
#endif

void setup()
{
#ifdef DEBUG
  Serial.begin(9600);
#endif

  setPinModes();

  // Set up UARTs
  SerialC.begin(BAUD_SERIALC);
  SerialD.begin(BAUD_SERIALD);
  SerialD.addMemoryForRead(readBuffer, FRAME_BYTES * 2);
  
  // Set up and load boot frame
  memset(incomingFrame, 0, FRAME_BYTES);
  incomingFrame[0] = 0b10000000;
  newIncomingFrame(true);
}

void loop()
{
  // Control data recieved; should be more than one byte
  if (SerialC.available() > 1) {
    uint8_t ctrl = SerialC.read();
    if (ctrl == 0x42) { // Character "B" for brightness
      brightness = SerialC.read();
    }
  }

  // Frame data recieved
  if (SerialD.available())
  {
    sinceSerial = 0;                                   // Reset time since data recieved; this implements the inter-frame gap
    incomingFrame[incomingByteCount] = SerialD.read(); // Save one byte to incoming frame; only one, to prevent clogging up the loop

    if (incomingByteCount < (FRAME_BYTES - 1))
    {
      incomingByteCount++; // If the frame isn't yet full, increment the counter
    }
    else
    {
      newIncomingFrame(true); // Or if it is full, load it up
    }
  }
  else if (sinceSerial > TIME_SERIAL_MS && incomingByteCount > 0)
  {
    newIncomingFrame(false); // And if we didn't get data but the timer has elapsed, reset the incoming frame
  }

  //  for (i = 0; i < sizeof(*incomingFrame); i++) {
  //  //  Serial.print(*(reinterpret_cast<uint8_t*>(incomingFrame)+i), HEX); Serial.print(" ");
  //  }
  //  Serial.println();

  // If we've completed a frame (row = 0 AND it's time for the next row)
  // AND there's a nextFrame that isn't the current frame
  // Load up the next frame and delete the current one
  if (currentRow == 0 && sinceRow >= TIME_ROW_US && nextFrame)
  {
    if (currentFrame)
    {
      delete currentFrame;
    }
    currentFrame = nextFrame;
    nextFrame = NULL;
  }

  // If there is a frame loaded, and it's time to show the next row
  if (currentFrame && sinceRow >= TIME_ROW_US)
  {
    displayLEDs(false); // First turn off LEDs (not really necessary but it prevents artefacts)
    // Write data out to drivers
    rowShiftOut((*currentFrame).aTop[currentRow], (*currentFrame).aBtm[currentRow], (*currentFrame).bTop[currentRow], (*currentFrame).bBtm[currentRow]);
    setColAddr(currentRow);    // Select which row this is for
    displayLEDs(true);         // Turn on LEDs
    if (currentRow < ROWS - 1) // Advance the row
    {
      currentRow++;
    }
    else
    {
      currentRow = 0;
    }
    sinceRow = 0; // Reset the row display timers
  }
}

// Reset the incomingFrame object
void newIncomingFrame(bool frameFull)
{
  if (frameFull) // Frame is full, load it up!
  {
// FPS counter for debugging
#ifdef DEBUG
    Serial.print((1000000 / sinceFrame), DEC);
    Serial.println(" FPS");
    sinceFrame = 0;
#endif

    nextFrame = new frameData; // New object for displaying the next frame
    // Copy the data in; couldn't get pointers to do this for some reason I don't understand
    memcpy(nextFrame, reinterpret_cast<frameData *>(incomingFrame), FRAME_BYTES);
  }
#ifdef DEBUG
  else
  {
    // Log to debug serial that we didn't complete the frame, along with how many bytes we did get
    Serial.print("* Incomplete frame = ");
    Serial.print(incomingByteCount, DEC);
  }
#endif
  // Clear the incoming frame
  incomingByteCount = 0;
  memset(incomingFrame, 0, FRAME_BYTES);
}

// Setup for pin modes and other fixed hardware parameters
void setPinModes()
{
  pinMode(PIN_ROW_CLOCK, OUTPUT);
  pinMode(PIN_ROW_STROBE, OUTPUT);
  pinMode(PIN_ROW_DATA_ATOP, OUTPUT);
  pinMode(PIN_ROW_DATA_ABTM, OUTPUT);
  pinMode(PIN_ROW_DATA_BTOP, OUTPUT);
  pinMode(PIN_ROW_DATA_BBTM, OUTPUT);
  pinMode(PIN_COL_ADDR0, OUTPUT);
  pinMode(PIN_COL_ADDR1, OUTPUT);
  pinMode(PIN_COL_ADDR2, OUTPUT);
  pinMode(PIN_COL_STROBE, OUTPUT);

  analogWriteFrequency(PIN_COL_STROBE, 375000);
}

// Shift out data for one row of LEDs on each line
void rowShiftOut(uint8_t *ptrDataATop, uint8_t *ptrDataABtm, uint8_t *ptrDataBTop, uint8_t *ptrDataBBtm)
{
  // Row strobe must be HIGH before sending data; should be already but just in case
  digitalWrite(PIN_ROW_STROBE, HIGH);

  uint8_t mask = 0x80;               // Defines which bit of the byte to send
  for (int i = 0; i < ROW_LEDS; i++) // Big loop through all LEDs for the row
  {
    // Set serial data pin for each line of data to currently selected bit
    digitalWrite(PIN_ROW_DATA_ATOP, (*ptrDataATop & mask));
    digitalWrite(PIN_ROW_DATA_ABTM, (*ptrDataABtm & mask));
    digitalWrite(PIN_ROW_DATA_BTOP, (*ptrDataBTop & mask));
    digitalWrite(PIN_ROW_DATA_BBTM, (*ptrDataBBtm & mask));

    mask >>= 1; // Advance to next bit; doing this instead of shifting the data itself

    // Clock pulse to set shift registers
    // Delays per A6810 datasheet; possibly able to go faster but this works
    delayNanoseconds(25);
    digitalWrite(PIN_ROW_CLOCK, LOW);
    delayNanoseconds(50);
    digitalWrite(PIN_ROW_CLOCK, HIGH);
    delayNanoseconds(25);

    // Every 8 bits, reset the mask back to bit 1 and advance to next byte
    if (i % 8 == 7)
    {
      mask = 0x80;
      ptrDataATop++;
      ptrDataABtm++;
      ptrDataBTop++;
      ptrDataBBtm++;
    }
  }

  // Strobe pulse to set latches and light up LEDs after all the registers are set for the rows
  delayNanoseconds(100);
  digitalWrite(PIN_ROW_STROBE, LOW);
  delayNanoseconds(50);
  digitalWrite(PIN_ROW_STROBE, HIGH);
}

// Set the address for which row to illuminate (column reference)
void setColAddr(int row)
{
  digitalWrite(PIN_COL_ADDR0, (row & 0b00000001));
  digitalWrite(PIN_COL_ADDR1, (row & 0b00000010));
  digitalWrite(PIN_COL_ADDR2, (row & 0b00000100));
}

// Turns the LEDs on or off by setting the strobe to the inverse of brightness or HIGH
void displayLEDs(bool on)
{
  if (on)
  {
    analogWrite(PIN_COL_STROBE, 0xFF - brightness);
  }
  else
  {
    digitalWrite(PIN_COL_STROBE, HIGH);
  }
}

#ifdef DEBUG
// Prints the time in microseconds since last called, for debugging
void printTime()
{
  Serial.print(" @ ");
  Serial.print(micros());
  Serial.print(" / ");
  Serial.println(sincePT);
  sincePT = 0;
}

// Load test data into frame
frameData *loadTestData(uint8_t d)
{
  frameData *frame = new frameData;
  memset(frame, d, sizeof(*frame));
  return frame;
}
#endif
